import { WebSocketServer } from 'ws';
import {
	MessageType,
	createMessage,
	parseMessage,
	PING_INTERVAL,
	log,
	ensureDirectories,
	deleteFile
} from './utils.js';
import { handleSync, handleJob, handleFinish } from './slave-handlers.js';

export class SlaveNode {
	constructor(slavePort) {
		this.slavePort = slavePort;
		this.wss = null;
		this.masterConnection = null;
		this.blendPath = null;
		this.cachedBlendPath = null;
		this.pingInterval = null;
		this.connected = false;
	}

	/**
	 * Start the slave node as a WebSocket server
	 */
	async start() {
		await ensureDirectories();
		log(`Starting slave node on port ${this.slavePort}`);

		this.wss = new WebSocketServer({ port: this.slavePort });

		this.wss.on('connection', (ws) => {
			log('Master connected');
			this.handleMasterConnection(ws);
		});

		log(`Slave server listening on port ${this.slavePort}`);
		log('Waiting for master to connect...');
	}

	/**
	 * Handle master connection
	 */
	handleMasterConnection(ws) {
		// If already connected to a master, close old connection
		if (this.masterConnection) {
			log('Replacing existing master connection');
			this.masterConnection.close();
			this.stopPingPong();
		}

		this.masterConnection = ws;
		this.connected = true;
		this.startPingPong();

		// Notify master that slave is ready
		this.send(MessageType.SLAVE_READY, {
			port: this.slavePort
		});

		ws.on('message', async (data) => {
			await this.handleMessage(data.toString());
		});

		ws.on('close', async () => {
			log('Master disconnected');
			this.connected = false;
			this.stopPingPong();
			this.masterConnection = null;

			// Clean up cached blend file on disconnect
			if (this.cachedBlendPath) {
				const deleted = await deleteFile(this.cachedBlendPath);
				if (deleted) {
					log(`Cleaned up cached blend file after disconnect: ${this.cachedBlendPath}`);
				}
				this.cachedBlendPath = null;
				this.blendPath = null;
			}
		});

		ws.on('error', (error) => {
			log(`WebSocket error: ${error.message}`);
		});
	}

	/**
	 * Start ping/pong keepalive
	 */
	startPingPong() {
		this.pingInterval = setInterval(() => {
			if (this.connected) {
				this.send(MessageType.PING, {});
			}
		}, PING_INTERVAL);
	}

	/**
	 * Stop ping/pong keepalive
	 */
	stopPingPong() {
		if (this.pingInterval) {
			clearInterval(this.pingInterval);
			this.pingInterval = null;
		}
	}

	/**
	 * Send message to master
	 * @param {string} type - Message type
	 * @param {object} payload - Message payload
	 */
	send(type, payload) {
		if (this.masterConnection && this.masterConnection.readyState === 1) { // OPEN
			this.masterConnection.send(createMessage(type, payload));
		}
	}

	/**
	 * Handle incoming message from master
	 * @param {string} data - Raw message data
	 */
	async handleMessage(data) {
		const message = parseMessage(data);
		if (!message) return;

		switch (message.type) {
			case MessageType.PING:
				this.send(MessageType.PONG, {});
				break;

			case MessageType.PONG:
				// Master acknowledged our ping
				break;

			case MessageType.SYNC:
				await handleSync(this, message.payload);
				break;

			case MessageType.JOB:
				await handleJob(this, message.payload);
				break;

			case MessageType.FINISH:
				await handleFinish(this, message.payload);
				break;

			default:
				log(`Unknown message type: ${message.type}`);
		}
	}

	/**
	 * Stop the slave node
	 */
	stop() {
		log('Stopping slave node');
		this.stopPingPong();
		if (this.masterConnection) {
			this.masterConnection.close();
		}
		if (this.wss) {
			this.wss.close();
		}
	}
}

/**
 * Start a slave node server
 * @param {number} slavePort - Slave's server port
 */
export async function startSlave(slavePort) {
	const slave = new SlaveNode(slavePort);
	await slave.start();
	return slave;
}

