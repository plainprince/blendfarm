import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { mkdir, readdir, rename, unlink } from 'fs/promises';
import { existsSync } from 'fs';
import { getBlenderPath } from './blender-resolver.js';

// Get __dirname equivalent in ES modules
export const __filename = fileURLToPath(import.meta.url);
export const __dirname = dirname(__filename);

// WebSocket message types
export const MessageType = {
	PING: 'PING',
	PONG: 'PONG',
	SYNC: 'SYNC',
	SYNC_COMPLETE: 'SYNC_COMPLETE',
	JOB: 'JOB',
	RESULT: 'RESULT',
	ERROR: 'ERROR',
	SLAVE_READY: 'SLAVE_READY',
	BENCHMARK_COMPLETE: 'BENCHMARK_COMPLETE',
	FINISH: 'FINISH'
};

// Blender path cache (undefined = not checked, string = found, null = not found)
let _blenderPath = undefined;

/**
 * Get Blender executable path (cached after first call)
 * @returns {Promise<string|null>} Path to Blender executable or null if not found
 */
export async function getBlenderExecutablePath() {
	if (_blenderPath !== undefined) return _blenderPath;

	_blenderPath = await getBlenderPath();
	return _blenderPath;
}

// Legacy export for backward compatibility (synchronous fallback)
export const BLENDER_PATH = process.env.BLENDER_PATH ||
	(process.platform === 'darwin' ? '/Applications/Blender.app/Contents/MacOS/Blender' :
		process.platform === 'win32' ? 'C:\\Program Files\\Blender Foundation\\Blender\\blender.exe' :
			'/usr/bin/blender');

// Ping interval in milliseconds
export const PING_INTERVAL = 5000;

// Directory paths
export const CACHE_DIR = join(__dirname, 'cache');
export const RENDER_DIR = join(__dirname, 'render');

/**
 * Ensure required directories exist
 */
export async function ensureDirectories() {
	await mkdir(CACHE_DIR, { recursive: true });
	await mkdir(RENDER_DIR, { recursive: true });
}

/**
 * Create a WebSocket message
 * @param {string} type - Message type from MessageType enum
 * @param {object} payload - Message payload
 * @returns {string} JSON string
 */
export function createMessage(type, payload = {}) {
	return JSON.stringify({ type, payload });
}

/**
 * Parse a WebSocket message
 * @param {string} data - Raw message data
 * @returns {object} Parsed message with type and payload
 */
export function parseMessage(data) {
	try {
		return JSON.parse(data);
	} catch (error) {
		console.error('Failed to parse message:', error);
		return null;
	}
}

/**
 * Format frame number with zero padding (4 digits)
 * @param {number} frame - Frame number
 * @returns {string} Padded frame number
 */
export function formatFrameNumber(frame) {
	return String(frame).padStart(4, '0');
}

/**
 * Generate unique filename for cached render
 * @param {string} prefix - Filename prefix
 * @returns {string} Full path to cache file
 */
export function generateCachePath(prefix = 'render') {
	const timestamp = Date.now();
	const random = Math.floor(Math.random() * 10000);
	return join(CACHE_DIR, `${prefix}_${timestamp}_${random}.png`);
}

/**
 * Calculate sample distribution based on performance metrics
 * @param {number} totalSamples - Total samples to distribute
 * @param {Array<{id: string, performance: number}>} slaves - Slaves with performance metrics
 * @returns {Array<{slaveId: string, samples: number}>} Sample allocation
 */
export function distributeSamples(totalSamples, slaves) {
	const totalPerformance = slaves.reduce((sum, slave) => sum + slave.performance, 0);

	let remainingSamples = totalSamples;
	const distribution = [];

	// Allocate samples proportionally to performance
	for (let i = 0; i < slaves.length - 1; i++) {
		const ratio = slaves[i].performance / totalPerformance;
		const samples = Math.floor(totalSamples * ratio);
		distribution.push({
			slaveId: slaves[i].id,
			samples
		});
		remainingSamples -= samples;
	}

	// Give remaining samples to last slave to ensure we render all samples
	distribution.push({
		slaveId: slaves[slaves.length - 1].id,
		samples: remainingSamples
	});

	return distribution;
}

/**
 * Sleep for specified milliseconds
 * @param {number} ms - Milliseconds to sleep
 * @returns {Promise<void>}
 */
export function sleep(ms) {
	return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Log with timestamp
 * @param {string} message - Log message
 */
export function log(message) {
	const timestamp = new Date().toISOString();
	console.log(`[${timestamp}] ${message}`);
}

/**
 * Backup render directory contents to timestamped directory
 * @returns {Promise<string|null>} Path to backup directory or null if nothing to backup
 */
export async function backupRenderDirectory() {
	try {
		const files = await readdir(RENDER_DIR);
		const renderFiles = files.filter(f => f.endsWith('.png') || f.endsWith('.mp4'));

		if (renderFiles.length === 0) {
			return null;
		}

		const backupDir = join(__dirname, `render_${Date.now()}`);
		await mkdir(backupDir, { recursive: true });

		log(`Backing up ${renderFiles.length} file(s) to ${backupDir}`);

		for (const file of renderFiles) {
			const sourcePath = join(RENDER_DIR, file);
			const destPath = join(backupDir, file);
			await rename(sourcePath, destPath);
		}

		log(`Backup complete: ${backupDir}`);
		return backupDir;
	} catch (error) {
		log(`Warning: Failed to backup render directory: ${error.message}`);
		return null;
	}
}

/**
 * Clean up all files in cache directory
 * @returns {Promise<number>} Number of files deleted
 */
export async function cleanupCacheDirectory() {
	try {
		const files = await readdir(CACHE_DIR);
		let deletedCount = 0;

		for (const file of files) {
			const filePath = join(CACHE_DIR, file);
			await unlink(filePath);
			deletedCount++;
		}

		if (deletedCount > 0) {
			log(`Cleaned up ${deletedCount} file(s) from cache directory`);
		}

		return deletedCount;
	} catch (error) {
		log(`Warning: Failed to cleanup cache directory: ${error.message}`);
		return 0;
	}
}

/**
 * Delete a specific file
 * @param {string} filePath - Path to file to delete
 * @returns {Promise<boolean>} True if deleted, false otherwise
 */
export async function deleteFile(filePath) {
	try {
		if (existsSync(filePath)) {
			await unlink(filePath);
			return true;
		}
		return false;
	} catch (error) {
		log(`Warning: Failed to delete file ${filePath}: ${error.message}`);
		return false;
	}
}
