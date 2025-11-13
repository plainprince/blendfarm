import { MessageType, RENDER_DIR, log, formatFrameNumber, backupRenderDirectory } from './utils.js';
import { join } from 'path';
import { writeFile } from 'fs/promises';
import {
	initProgress,
	updateAnimationProgress,
	cleanupProgress,
	loadProgress,
	canResume
} from './progress-tracker.js';
import { encodeVideo, buildInputPattern } from './video-encoder.js';

/**
 * Render animation (all frames)
 * @param {object} masterNode - Master node instance
 */
export async function renderAnimation(masterNode) {
	const { frameStart, frameEnd } = masterNode.metadata;

	// Handle output protection
	if (!masterNode.options.overwrite) {
		await backupRenderDirectory();
	}

	// Initialize progress tracking
	let progressState = null;
	let startFrame = frameStart;

	if (masterNode.options.resume) {
		const savedProgress = await loadProgress();
		if (canResume(savedProgress, 'animation')) {
			log(`Resuming from previous progress: ${savedProgress.completedFrames.length} frames completed`);
			progressState = savedProgress;
			// Skip already completed frames
			startFrame = Math.max(...savedProgress.completedFrames) + 1;
			if (startFrame > frameEnd) {
				log('All frames already completed!');
				return;
			}
		}
	}

	if (!progressState) {
		progressState = await initProgress('animation', { frameStart, frameEnd });
	}

	log(`Rendering animation: frames ${frameStart} to ${frameEnd}`);

	const readySlaves = Array.from(masterNode.slaves.values()).filter(s => s.ready);
	let currentFrame = startFrame;
	const activeJobs = new Set();
	const completedFrames = new Map(); // frame -> imagePath

	// Restore completed frames from resume
	if (progressState.completedFrames) {
		for (const frame of progressState.completedFrames) {
			const frameNum = formatFrameNumber(frame);
			const outputPath = join(RENDER_DIR, `${frameNum}.png`);
			completedFrames.set(frame, outputPath);
		}
	}

	// Distribute frames round-robin
	let slaveIndex = 0;

	while ((currentFrame <= frameEnd || activeJobs.size > 0) && !masterNode.shouldStop) {
		// Check for stop signal
		if (masterNode.shouldStop) {
			log('Render interrupted by stop signal');
			break;
		}

		// Assign frames to available slaves
		while (currentFrame <= frameEnd && slaveIndex < readySlaves.length && !masterNode.shouldStop) {
			const slave = readySlaves[slaveIndex];

			// Check if slave is available (no current job)
			if (!slave.currentJob) {
				const jobId = masterNode.createJob({
					slaveId: slave.id,
					frame: currentFrame,
					samples: masterNode.metadata.samples,
					isBenchmark: false
				});

				activeJobs.add(jobId);
				slave.currentJob = jobId;

				masterNode.sendToSlave(slave.id, MessageType.JOB, {
					jobId,
					frame: currentFrame,
					samples: masterNode.metadata.samples,
					isBenchmark: false
				});

				log(`Assigned frame ${currentFrame} to ${slave.id}`);
				currentFrame++;
			}

			slaveIndex = (slaveIndex + 1) % readySlaves.length;

			// Avoid infinite loop if all slaves are busy
			if (activeJobs.size >= readySlaves.length) {
				break;
			}
		}

		// Wait a bit for jobs to complete
		await new Promise(resolve => setTimeout(resolve, 100));

		// Check for completed jobs
		for (const jobId of activeJobs) {
			const job = masterNode.jobs.get(jobId);
			if (job && job.completed) {
				activeJobs.delete(jobId);

				// Free up the slave
				const slave = masterNode.slaves.get(job.slaveId);
				if (slave) {
					slave.currentJob = null;
				}

				// Save completed frame
				if (job.imagePath) {
					const frameNum = formatFrameNumber(job.frame);
					const outputPath = join(RENDER_DIR, `${frameNum}.png`);

					// Write the image data to file
					const imageBuffer = Buffer.from(job.imageData, 'base64');
					await writeFile(outputPath, imageBuffer);

					completedFrames.set(job.frame, outputPath);

					// Update progress
					await updateAnimationProgress(progressState, job.frame);
				}
			}
		}
	}

	log(`Animation render complete: ${completedFrames.size} frames`);

	// Clean up progress tracking
	await cleanupProgress();

	// Encode video if requested
	if (masterNode.options.encodeVideo) {
		log('Starting video encoding...');
		try {
			const inputPattern = buildInputPattern(RENDER_DIR);
			const outputPath = masterNode.options.videoOutput || join(RENDER_DIR, 'animation.mp4');

			await encodeVideo({
				inputPattern,
				outputPath,
				frameRate: 24, // Could be extracted from blend file metadata
				crf: masterNode.options.videoCrf || 17,
				preset: masterNode.options.videoPreset || 'medium'
			});

			log(`Video saved: ${outputPath}`);
		} catch (error) {
			log(`Video encoding failed: ${error.message}`);
		}
	}

	// Cleanup and exit (stop() sends FINISH message)
	masterNode.stop();
}

