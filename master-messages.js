import { MessageType, log } from './utils.js';
import { readFile } from 'fs/promises';

/**
 * Handle slave ready message
 */
export async function handleSlaveReady(masterNode, slaveId, payload) {
	const slave = masterNode.slaves.get(slaveId);
	if (!slave) return;

	log(`Slave ${slaveId} is ready`);
	slave.ready = false; // Not ready until blend file is synced
	slave.syncComplete = false; // Track sync completion

	// Read blend file and send as base64
	try {
		const blendFileBuffer = await readFile(masterNode.blendPath);
		const blendFileBase64 = blendFileBuffer.toString('base64');
		const blendFileId = `blend_${Date.now()}`;

		log(`Sending blend file to ${slaveId} (${(blendFileBuffer.length / 1024 / 1024).toFixed(2)} MB)`);

		masterNode.sendToSlave(slaveId, MessageType.SYNC, {
			blendFileData: blendFileBase64,
			blendFileId: blendFileId
		});
	} catch (error) {
		log(`Error reading blend file for ${slaveId}: ${error.message}`);
		return;
	}
}

/**
 * Handle sync complete message (slave has saved blend file)
 */
export async function handleSyncComplete(masterNode, slaveId, payload) {
	const slave = masterNode.slaves.get(slaveId);
	if (!slave) return;

	log(`Slave ${slaveId} sync complete`);
	slave.syncComplete = true;
	slave.ready = true; // Now truly ready

	// Check if all slaves have completed sync
	const allSlaves = Array.from(masterNode.slaves.values());
	const allSynced = allSlaves.every(s => s.syncComplete);

	if (allSynced && allSlaves.length === masterNode.slaveAddresses.length) {
		log(`All ${masterNode.slaveAddresses.length} slaves have synced blend files`);
		await masterNode.startRendering();
	}
}

/**
 * Handle benchmark completion
 */
export async function handleBenchmarkComplete(masterNode, slaveId, payload) {
	const { jobId, duration, imagePath, imageData } = payload;
	const job = masterNode.jobs.get(jobId);

	if (job) {
		job.completed = true;
		job.duration = duration;
		job.imagePath = imagePath;
		job.imageData = imageData;

		log(`Benchmark complete for ${slaveId}: ${duration}ms`);
	}
}

/**
 * Handle render result
 */
export async function handleResult(masterNode, slaveId, payload) {
	const { jobId, frame, samples, duration, imagePath, imageData } = payload;
	const job = masterNode.jobs.get(jobId);

	if (job) {
		job.completed = true;
		job.duration = duration;
		job.imagePath = imagePath;
		job.imageData = imageData;

		log(`Job ${jobId} complete: frame ${frame}, ${samples} samples, ${duration}ms`);
	}
}

/**
 * Handle error from slave
 */
export async function handleError(masterNode, slaveId, payload) {
	const { jobId, error } = payload;
	log(`Error from ${slaveId} (job ${jobId}): ${error}`);

	const job = masterNode.jobs.get(jobId);
	if (job) {
		job.completed = true;
		job.error = error;
	}

	// Track error for crash recovery
	await masterNode.trackSlaveError(slaveId);
}

/**
 * Handle slave disconnect
 */
export function handleSlaveDisconnect(masterNode, slaveId) {
	masterNode.stopSlavePing(slaveId);

	const slave = masterNode.slaves.get(slaveId);
	if (slave && slave.currentJob) {
		if (masterNode.specificFrame !== null) {
			log(`Slave ${slaveId} disconnected during single-frame render`);
		} else {
			log(`Slave ${slaveId} disconnected during animation render - stopping`);
			masterNode.stop();
			process.exit(1);
		}
	}

	masterNode.slaves.delete(slaveId);
}

