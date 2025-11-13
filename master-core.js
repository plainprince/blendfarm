import WebSocket from 'ws';
import { extractBlendMetadata } from './blender-executor.js';
import {
	MessageType,
	createMessage,
	parseMessage,
	PING_INTERVAL,
	log,
	ensureDirectories,
	cleanupCacheDirectory
} from './utils.js';
import { renderSingleFrame } from './master-singleframe.js';
import { renderAnimation } from './master-animation.js';
import {
	handleSlaveReady,
	handleSyncComplete,
	handleBenchmarkComplete,
	handleResult,
	handleError,
	handleSlaveDisconnect
} from './master-messages.js';

export class MasterNode {
	constructor(blendPath, slaveAddresses, specificFrame = null, options = {}) {
		this.blendPath = blendPath;
		this.slaveAddresses = slaveAddresses;
		this.specificFrame = specificFrame;
		this.options = options;
		this.slaves = new Map();
		this.metadata = null;
		this.jobCounter = 0;
		this.jobs = new Map();
		this.pingIntervals = new Map();
		this.shouldStop = false; // Flag for graceful shutdown

		// Crash recovery tracking
		this.slaveErrors = new Map(); // slaveId -> error count
		this.slaveTimeouts = new Map(); // slaveId -> timeout count
		this.jobTimeouts = new Map(); // jobId -> timeout timestamp
	}

	async start() {
		await ensureDirectories();
		log(`Starting master node`);
		log(`Blend file: ${this.blendPath}`);
		try {
			this.metadata = await extractBlendMetadata(this.blendPath);
		} catch (error) {
			console.error(`Failed to extract metadata: ${error.message}`);
			process.exit(1);
		}
		log(`Connecting to ${this.slaveAddresses.length} slave(s)...`);
		for (const slaveAddress of this.slaveAddresses) {
			this.connectToSlave(slaveAddress);
		}
	}

	connectToSlave(address) {
		log(`Connecting to slave at ${address}...`);
		const ws = new WebSocket(`ws://${address}`);
		const slaveId = `slave_${address.replace(/[:.]/g, '_')}`;
		ws.on('open', () => {
			log(`Connected to slave ${slaveId}`);

			const slave = {
				id: slaveId,
				ws,
				address,
				ready: false,
				syncComplete: false,
				performance: 0,
				currentJob: null,
				benchmarkComplete: false
			};

			this.slaves.set(slaveId, slave);
			this.startSlavePing(slaveId);
		});

		ws.on('message', async (data) => {
			await this.handleSlaveMessage(slaveId, data.toString());
		});

		ws.on('close', () => {
			log(`Slave ${slaveId} disconnected`);
			handleSlaveDisconnect(this, slaveId);
		});

		ws.on('error', (error) => {
			log(`Slave ${slaveId} error: ${error.message}`);
		});
	}

	async handleSlaveMessage(slaveId, data) {
		const message = parseMessage(data);
		if (!message) return;

		const slave = this.slaves.get(slaveId);
		if (!slave) return;

		switch (message.type) {
			case MessageType.PING:
				this.sendToSlave(slaveId, MessageType.PONG, {});
				break;
			case MessageType.PONG:
				break;
			case MessageType.SLAVE_READY:
				await handleSlaveReady(this, slaveId, message.payload);
				break;
			case MessageType.SYNC_COMPLETE:
				await handleSyncComplete(this, slaveId, message.payload);
				break;
			case MessageType.BENCHMARK_COMPLETE:
				await handleBenchmarkComplete(this, slaveId, message.payload);
				break;
			case MessageType.RESULT:
				await handleResult(this, slaveId, message.payload);
				break;
			case MessageType.ERROR:
				await handleError(this, slaveId, message.payload);
				break;
			default:
				log(`Unknown message type from ${slaveId}: ${message.type}`);
		}
	}

	startSlavePing(slaveId) {
		const interval = setInterval(() => {
			const slave = this.slaves.get(slaveId);
			if (slave && slave.ws.readyState === 1) {
				this.sendToSlave(slaveId, MessageType.PING, {});
			}
		}, PING_INTERVAL);

		this.pingIntervals.set(slaveId, interval);
	}

	stopSlavePing(slaveId) {
		const interval = this.pingIntervals.get(slaveId);
		if (interval) {
			clearInterval(interval);
			this.pingIntervals.delete(slaveId);
		}
	}

	sendToSlave(slaveId, type, payload) {
		const slave = this.slaves.get(slaveId);
		if (slave && slave.ws.readyState === 1) {
			slave.ws.send(createMessage(type, payload));
		}
	}

	sendFinishToAllSlaves() {
		log('Sending FINISH message to all slaves');
		for (const [slaveId, slave] of this.slaves) {
			if (slave.ws && slave.ws.readyState === 1) {
				this.sendToSlave(slaveId, MessageType.FINISH, {});
			}
		}
	}

	async startRendering() {
		if (this.specificFrame !== null) {
			await renderSingleFrame(this);
		} else {
			await renderAnimation(this);
		}
	}

	createJob(jobDetails) {
		const jobId = `job_${this.jobCounter++}`;
		this.jobs.set(jobId, {
			id: jobId,
			...jobDetails,
			completed: false,
			duration: null,
			imagePath: null,
			imageData: null
		});

		const slave = this.slaves.get(jobDetails.slaveId);
		if (slave) {
			slave.currentJob = jobId;
		}

		return jobId;
	}

	async waitForJobs(jobIds) {
		const jobStartTimes = new Map();
		const TIMEOUT_MS = 30000; // 30 seconds

		// Record start times for all jobs
		for (const jobId of jobIds) {
			jobStartTimes.set(jobId, Date.now());
		}

		while (true) {
			// Check for stop signal
			if (this.shouldStop) {
				log('Waiting for jobs interrupted by stop signal');
				break;
			}

			const allComplete = jobIds.every(jobId => {
				const job = this.jobs.get(jobId);
				return job && job.completed;
			});

			if (allComplete) {
				break;
			}

			// Check for timeouts
			for (const jobId of jobIds) {
				const job = this.jobs.get(jobId);
				if (job && !job.completed) {
					const elapsed = Date.now() - jobStartTimes.get(jobId);
					if (elapsed > TIMEOUT_MS) {
						// Record timeout for this slave
						await this.handleJobTimeout(job.slaveId);
						// Reset the timer
						jobStartTimes.set(jobId, Date.now());
					}
				}
			}

			await new Promise(resolve => setTimeout(resolve, 100));
		}
	}

	/**
	 * Handle job timeout for a slave
	 * @param {string} slaveId - Slave that timed out
	 */
	async handleJobTimeout(slaveId) {
		const timeoutCount = (this.slaveTimeouts.get(slaveId) || 0) + 1;
		this.slaveTimeouts.set(slaveId, timeoutCount);

		log(`Slave ${slaveId} timeout ${timeoutCount}/3`);

		if (timeoutCount >= 3) {
			log(`Slave ${slaveId} has timed out 3 times, triggering recovery`);
			await this.triggerCrashRecovery();
		}
	}

	/**
	 * Track slave error
	 * @param {string} slaveId - Slave that errored
	 */
	async trackSlaveError(slaveId) {
		const errorCount = (this.slaveErrors.get(slaveId) || 0) + 1;
		this.slaveErrors.set(slaveId, errorCount);

		log(`Slave ${slaveId} error ${errorCount}/3`);

		if (errorCount >= 3) {
			log(`Slave ${slaveId} has errored 3 times, triggering recovery`);
			await this.triggerCrashRecovery();
		}
	}

	/**
	 * Trigger crash recovery - clean cache and reset state
	 */
	async triggerCrashRecovery() {
		log('=== CRASH RECOVERY TRIGGERED ===');
		log('Cleaning up cache directory...');

		await cleanupCacheDirectory();

		// Reset error tracking
		this.slaveErrors.clear();
		this.slaveTimeouts.clear();
		this.jobTimeouts.clear();

		log('Master ready for new render job');
	}

	stop() {
		log('Stopping master node');
		this.shouldStop = true; // Signal to stop rendering loops

		// Stop all ping intervals first
		for (const slaveId of this.slaves.keys()) {
			this.stopSlavePing(slaveId);
		}

		// Send FINISH message to all slaves
		this.sendFinishToAllSlaves();

		// Close all WebSocket connections immediately
		for (const [slaveId, slave] of this.slaves) {
			if (slave.ws) {
				try {
					slave.ws.close();
				} catch (error) {
					// Ignore errors during forced close
				}
			}
		}

		this.slaves.clear();
	}
}

