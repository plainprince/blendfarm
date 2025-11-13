import { renderFrame } from './blender-executor.js';
import { MessageType, log, deleteFile, CACHE_DIR } from './utils.js';
import { readFile, writeFile } from 'fs/promises';
import { join } from 'path';

/**
 * Handle SYNC message (receive blend file and save to cache)
 * @param {object} slaveNode - Slave node instance
 * @param {object} payload - Message payload
 */
export async function handleSync(slaveNode, payload) {
	const { blendFileData, blendFileId } = payload;

	if (!blendFileData) {
		log('Error: No blend file data received in SYNC message');
		return;
	}

	try {
		// Decode base64 and save to cache directory
		const blendFileBuffer = Buffer.from(blendFileData, 'base64');
		const cachedBlendPath = join(CACHE_DIR, `${Date.now()}.blend`);

		await writeFile(cachedBlendPath, blendFileBuffer);

		log(`Received and saved blend file to cache (${(blendFileBuffer.length / 1024 / 1024).toFixed(2)} MB)`);
		log(`Cached blend file: ${cachedBlendPath}`);

		// Store the cached blend path for rendering
		slaveNode.blendPath = cachedBlendPath;
		slaveNode.cachedBlendPath = cachedBlendPath; // Track for cleanup

		// Notify master that sync is complete
		slaveNode.send(MessageType.SYNC_COMPLETE, {
			blendFileId: blendFileId
		});
	} catch (error) {
		log(`Error saving blend file to cache: ${error.message}`);
		slaveNode.send(MessageType.ERROR, {
			error: `Failed to save blend file: ${error.message}`
		});
	}
}

/**
 * Handle JOB message (render request)
 * @param {object} slaveNode - Slave node instance
 * @param {object} payload - Job details
 */
export async function handleJob(slaveNode, payload) {
	const {
		jobId,
		frame,
		samples,
		isBenchmark = false
	} = payload;

	log(`Received job ${jobId}: frame ${frame}, samples ${samples}${isBenchmark ? ' (benchmark)' : ''}`);

	if (!slaveNode.blendPath) {
		slaveNode.send(MessageType.ERROR, {
			jobId,
			error: 'No blend file synced'
		});
		return;
	}

	try {
		const startTime = Date.now();

		// Render the frame
		const result = await renderFrame({
			blendPath: slaveNode.blendPath,
			frame,
			samples,
			overwrite: true,
			placeholder: false
		});

		const duration = Date.now() - startTime;

		// Read the rendered image as base64
		const imageBuffer = await readFile(result.path);
		const imageBase64 = imageBuffer.toString('base64');

		// Send result back to master
		if (isBenchmark) {
			slaveNode.send(MessageType.BENCHMARK_COMPLETE, {
				jobId,
				duration,
				imagePath: result.path,
				imageData: imageBase64
			});
		} else {
			slaveNode.send(MessageType.RESULT, {
				jobId,
				frame,
				samples,
				duration,
				imagePath: result.path,
				imageData: imageBase64
			});
		}

		log(`Job ${jobId} completed in ${duration}ms`);

		// Clean up the rendered file immediately after sending
		const deleted = await deleteFile(result.path);
		if (deleted) {
			log(`Cleaned up cache file: ${result.path}`);
		}
	} catch (error) {
		log(`Job ${jobId} failed: ${error.message}`);
		slaveNode.send(MessageType.ERROR, {
			jobId,
			frame,
			error: error.message
		});

		// Try to clean up any partial renders on error
		// This catches cases where the file was created but processing failed
		if (error.path) {
			await deleteFile(error.path);
		}
	}
}

/**
 * Handle FINISH message (cleanup cached blend file)
 * @param {object} slaveNode - Slave node instance
 * @param {object} payload - Message payload
 */
export async function handleFinish(slaveNode, payload) {
	log('Received FINISH message from master');

	if (slaveNode.cachedBlendPath) {
		const deleted = await deleteFile(slaveNode.cachedBlendPath);
		if (deleted) {
			log(`Cleaned up cached blend file: ${slaveNode.cachedBlendPath}`);
		}
		slaveNode.cachedBlendPath = null;
		slaveNode.blendPath = null;
	}
}

