#!/usr/bin/env node

import { config as dotenvConfig } from 'dotenv';
import { Command } from 'commander';
import { startMaster } from './master.js';
import { startSlave } from './slave.js';
import { log, getBlenderExecutablePath } from './utils.js';
import { existsSync } from 'fs';
import { join } from 'path';
import { ensureBlenderInstalled } from './blender-downloader.js';

const program = new Command();

program
	.name('blendfarm')
	.description('Distributed Blender render farm with performance-based sample allocation')
	.version('1.0.0');

// Master and slave modes
program
	.option('-m, --master', 'Run as master node')
	.option('-s, --slave', 'Run as slave node')
	.option('--blend <path>', 'Path to .blend file (master only)')
	.option('--frame <number>', 'Specific frame to render (master only, omit for animation)')
	.option('--port <number>', 'Port number for slave server', '3000')
	.option('--slaves <list>', 'Comma-separated list of slave addresses to connect to (master only, e.g., "localhost:3001,localhost:3002")')
	.option('--dotenv-path <path>', 'Path to .env file to load environment variables')
	.option('--encode-video', 'Encode animation frames to video after rendering (animation mode only)')
	.option('--output <path>', 'Output path for video file (default: render/animation.mp4)', 'render/animation.mp4')
	.option('--video-crf <number>', 'Video encoding CRF quality (lower = better, 15-23 recommended)', '17')
	.option('--video-preset <name>', 'Video encoding preset (ultrafast/superfast/veryfast/faster/fast/medium/slow/slower/veryslow)', 'medium')
	.option('--overwrite', 'Overwrite existing render output without backing up')
	.option('--resume', 'Resume from previous render progress (if cache.json exists)')
	.option('--download-blender [version]', 'Pre-download Blender version (default: latest). Auto-downloads if missing when starting slave.');

program.parse(process.argv);

const options = program.opts();

// Keep reference to master/slave instances for cleanup
let masterInstance = null;
let slaveInstance = null;

// Main async function to handle startup
(async () => {
	// Load dotenv if specified, or auto-detect
	if (options.dotenvPath) {
		if (existsSync(options.dotenvPath)) {
			log(`Loading environment variables from ${options.dotenvPath}`);
			dotenvConfig({ path: options.dotenvPath, override: false });
		} else {
			console.error(`Error: .env file not found at ${options.dotenvPath}`);
			process.exit(1);
		}
	} else {
		// Auto-detect .env files in current directory and parent directory
		const cwd = process.cwd();
		const possiblePaths = [
			join(cwd, '.env'),
			join(cwd, '..', '.env')
		];

		for (const envPath of possiblePaths) {
			if (existsSync(envPath)) {
				log(`Auto-detected and loading environment variables from ${envPath}`);
				dotenvConfig({ path: envPath, override: false });
				break; // Only load the first one found
			}
		}
	}

	// Validate mutually exclusive modes
	if (options.master && options.slave) {
		console.error('Error: Cannot run as both master and slave');
		process.exit(1);
	}

	if (!options.master && !options.slave) {
		console.error('Error: Must specify either --master or --slave mode');
		program.help();
		process.exit(1);
	}

	// Check if Blender is available before starting (SLAVE ONLY)
	if (options.slave) {
		// 1. Check for download flag
		if (options.downloadBlender !== undefined) {
			const version = typeof options.downloadBlender === 'string' ? options.downloadBlender : 'latest';
			log(`Downloading Blender ${version}...`);
			try {
				await ensureBlenderInstalled(version);
				log(`Blender ${version} downloaded successfully.`);
			} catch (error) {
				console.error(`\nError: Failed to download Blender ${version}`);
				console.error(`Error: ${error.message}`);
				process.exit(1);
			}
		}

		// 2. Check BLENDER_PATH
		// 3. Check default paths
		const blenderPath = await getBlenderExecutablePath();

		if (!blenderPath || !existsSync(blenderPath)) {
			console.error('\nError: Blender executable not found!');
			console.error('\nSlaves need Blender installed to render.');
			console.error('\nPlease do one of the following:');
			console.error('  1. Download Blender: bun run index.js --slave --port 3001 --download-blender');
			console.error('  2. Set BLENDER_PATH environment variable to your Blender installation');
			console.error('  3. Install Blender to default system location');
			process.exit(1);
		}

		log(`Using Blender: ${blenderPath}`);
	}

	// Run in master mode
	if (options.master) {
		if (!options.blend) {
			console.error('Error: --blend <path> is required in master mode');
			process.exit(1);
		}

		if (!options.slaves) {
			console.error('Error: --slaves <list> is required in master mode');
			process.exit(1);
		}

		const blendPath = options.blend;
		const slaveAddresses = options.slaves.split(',').map(s => s.trim());
		const specificFrame = options.frame ? parseInt(options.frame, 10) : null;

		log('=== Starting Blender Farm Master ===');
		log(`Blend file: ${blendPath}`);
		log(`Connecting to slaves: ${slaveAddresses.join(', ')}`);
		if (specificFrame !== null) {
			log(`Mode: Single frame (${specificFrame})`);
		} else {
			log('Mode: Animation');
			if (options.encodeVideo) {
				log(`Video encoding enabled: ${options.output}`);
				log(`Video settings: CRF=${options.videoCrf}, Preset=${options.videoPreset}`);
			}
		}

		// Pass additional options to master
		const masterOptions = {
			encodeVideo: options.encodeVideo && specificFrame === null,
			videoOutput: options.output,
			videoCrf: parseInt(options.videoCrf, 10),
			videoPreset: options.videoPreset,
			overwrite: options.overwrite || false,
			resume: options.resume || false
		};

		startMaster(blendPath, slaveAddresses, specificFrame, masterOptions).then(instance => {
			masterInstance = instance;
		}).catch(error => {
			console.error(`Master failed: ${error.message}`);
			process.exit(1);
		});
	}

	// Run in slave mode
	if (options.slave) {
		const slavePort = parseInt(options.port, 10);

		log('=== Starting Blender Farm Slave ===');
		log(`Slave server port: ${slavePort}`);
		log('Waiting for master connection...');

		startSlave(slavePort).then(instance => {
			slaveInstance = instance;
		}).catch(error => {
			console.error(`Slave failed: ${error.message}`);
			process.exit(1);
		});
	}

})(); // End of async IIFE

// Handle graceful shutdown
process.on('SIGINT', async () => {
	log('Received SIGINT, shutting down...');

	if (masterInstance) {
		try {
			masterInstance.stop();
		} catch (error) {
			log(`Error stopping master: ${error.message}`);
		}
	}

	if (slaveInstance) {
		try {
			slaveInstance.stop();
		} catch (error) {
			log(`Error stopping slave: ${error.message}`);
		}
	}

	// Force exit after a short delay to allow cleanup
	setTimeout(() => {
		process.exit(0);
	}, 1000);
});

process.on('SIGTERM', async () => {
	log('Received SIGTERM, shutting down...');

	if (masterInstance) {
		try {
			masterInstance.stop();
		} catch (error) {
			log(`Error stopping master: ${error.message}`);
		}
	}

	if (slaveInstance) {
		try {
			slaveInstance.stop();
		} catch (error) {
			log(`Error stopping slave: ${error.message}`);
		}
	}

	// Force exit after a short delay to allow cleanup
	setTimeout(() => {
		process.exit(0);
	}, 1000);
});
