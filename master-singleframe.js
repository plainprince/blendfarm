import { compositeFinalImage } from './image-compositor.js';
import { MessageType, RENDER_DIR, log, distributeSamples, backupRenderDirectory } from './utils.js';
import { join } from 'path';
import {
	initProgress,
	updateSingleFrameProgress,
	cleanupProgress,
	loadProgress,
	canResume
} from './progress-tracker.js';

/**
 * Render a single frame with benchmarking and sample distribution
 * @param {object} masterNode - Master node instance
 */
export async function renderSingleFrame(masterNode) {
	const frame = masterNode.specificFrame;
	const totalSamples = masterNode.metadata.samples;

	// Handle output protection
	if (!masterNode.options.overwrite) {
		await backupRenderDirectory();
	}

	// Initialize progress tracking
	let progressState = null;
	if (masterNode.options.resume) {
		const savedProgress = await loadProgress();
		if (canResume(savedProgress, 'singleframe')) {
			log(`Resuming from previous progress: ${savedProgress.currentSample}/${savedProgress.totalSamples} samples`);
			progressState = savedProgress;
		}
	}

	if (!progressState) {
		progressState = await initProgress('singleframe', { totalSamples });
	}

	log(`Rendering single frame ${frame} with ${totalSamples} samples`);
	log('Starting benchmark phase...');

	// Phase 1: Benchmark all slaves
	const readySlaves = Array.from(masterNode.slaves.values()).filter(s => s.ready);
	const benchmarkJobs = [];

	for (const slave of readySlaves) {
		const jobId = masterNode.createJob({
			slaveId: slave.id,
			frame,
			samples: 1,
			isBenchmark: true
		});

		benchmarkJobs.push(jobId);

		masterNode.sendToSlave(slave.id, MessageType.JOB, {
			jobId,
			frame,
			samples: 1,
			isBenchmark: true
		});
	}

	// Wait for all benchmarks to complete
	await masterNode.waitForJobs(benchmarkJobs);

	// Update progress after benchmark
	await updateSingleFrameProgress(progressState, readySlaves.length);

	// Calculate performance metrics
	for (const slave of readySlaves) {
		const benchmarkJob = masterNode.jobs.get(slave.currentJob);
		if (benchmarkJob && benchmarkJob.duration) {
			slave.performance = Math.round(1000000 / benchmarkJob.duration);
			log(`Slave ${slave.id} performance: ${slave.performance} (${benchmarkJob.duration}ms for 1 sample)`);
		}
	}

	// Phase 2: Distribute remaining samples
	const remainingSamples = totalSamples - readySlaves.length; // Subtract benchmark samples
	const distribution = distributeSamples(remainingSamples, readySlaves.map(s => ({
		id: s.id,
		performance: s.performance
	})));

	log('Sample distribution:');
	for (const dist of distribution) {
		log(`  ${dist.slaveId}: ${dist.samples} samples`);
	}

	// Send render jobs
	const renderJobs = [];
	for (const dist of distribution) {
		if (dist.samples > 0) {
			const jobId = masterNode.createJob({
				slaveId: dist.slaveId,
				frame,
				samples: dist.samples,
				isBenchmark: false
			});

			renderJobs.push(jobId);

			masterNode.sendToSlave(dist.slaveId, MessageType.JOB, {
				jobId,
				frame,
				samples: dist.samples,
				isBenchmark: false
			});
		}
	}

	// Wait for all renders to complete
	await masterNode.waitForJobs(renderJobs);

	// Update progress after render completion
	await updateSingleFrameProgress(progressState, totalSamples);

	// Phase 3: Composite all images
	log('All renders complete, compositing...');

	const imageBuffers = [];

	// Include benchmark images (convert base64 to Buffer)
	for (const slave of readySlaves) {
		const benchmarkJob = Array.from(masterNode.jobs.values()).find(
			j => j.slaveId === slave.id && j.isBenchmark
		);
		if (benchmarkJob && benchmarkJob.imageData) {
			imageBuffers.push(Buffer.from(benchmarkJob.imageData, 'base64'));
		}
	}

	// Include render images (convert base64 to Buffer)
	for (const jobId of renderJobs) {
		const job = masterNode.jobs.get(jobId);
		if (job && job.imageData) {
			imageBuffers.push(Buffer.from(job.imageData, 'base64'));
		}
	}

	const outputPath = join(RENDER_DIR, 'main.png');
	await compositeFinalImage(imageBuffers, outputPath);

	log(`Single frame render complete: ${outputPath}`);

	// Clean up progress tracking
	await cleanupProgress();

	// Cleanup and exit (stop() sends FINISH message)
	masterNode.stop();
}

