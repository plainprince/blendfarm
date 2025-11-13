import { join } from 'path';
import { readFile, writeFile, unlink } from 'fs/promises';
import { existsSync } from 'fs';
import { RENDER_DIR, log } from './utils.js';

const CACHE_JSON_PATH = join(RENDER_DIR, 'cache.json');

/**
 * Progress state structure
 * @typedef {Object} ProgressState
 * @property {string} mode - 'animation' or 'singleframe'
 * @property {number} [currentFrame] - Current frame being rendered (animation mode)
 * @property {number} [totalFrames] - Total frames to render (animation mode)
 * @property {number} [currentSample] - Current sample being rendered (singleframe mode)
 * @property {number} [totalSamples] - Total samples to render (singleframe mode)
 * @property {Array<number>} [completedFrames] - List of completed frame numbers
 * @property {number} startTime - Timestamp when rendering started
 * @property {number} lastUpdateTime - Timestamp of last update
 */

/**
 * Initialize progress tracking
 * @param {string} mode - 'animation' or 'singleframe'
 * @param {object} params - Mode-specific parameters
 * @returns {Promise<ProgressState>}
 */
export async function initProgress(mode, params) {
	const state = {
		mode,
		startTime: Date.now(),
		lastUpdateTime: Date.now()
	};

	if (mode === 'animation') {
		state.currentFrame = params.frameStart;
		state.totalFrames = params.frameEnd - params.frameStart + 1;
		state.completedFrames = [];
	} else if (mode === 'singleframe') {
		state.currentSample = 0;
		state.totalSamples = params.totalSamples;
	}

	await saveProgress(state);
	return state;
}

/**
 * Update progress for animation mode
 * @param {ProgressState} state - Current progress state
 * @param {number} completedFrame - Frame number that was completed
 * @returns {Promise<ProgressState>}
 */
export async function updateAnimationProgress(state, completedFrame) {
	state.completedFrames.push(completedFrame);
	state.currentFrame = completedFrame + 1;
	state.lastUpdateTime = Date.now();

	await saveProgress(state);

	const progress = (state.completedFrames.length / state.totalFrames) * 100;
	const eta = calculateETA(state);

	log(`Progress: Frame ${state.completedFrames.length}/${state.totalFrames} (${progress.toFixed(1)}%) - ETA: ${eta}`);

	return state;
}

/**
 * Update progress for single frame mode
 * @param {ProgressState} state - Current progress state
 * @param {number} completedSamples - Number of samples completed
 * @returns {Promise<ProgressState>}
 */
export async function updateSingleFrameProgress(state, completedSamples) {
	state.currentSample = completedSamples;
	state.lastUpdateTime = Date.now();

	await saveProgress(state);

	const progress = (state.currentSample / state.totalSamples) * 100;
	const eta = calculateETA(state);

	log(`Progress: Samples ${state.currentSample}/${state.totalSamples} (${progress.toFixed(1)}%) - ETA: ${eta}`);

	return state;
}

/**
 * Calculate ETA based on current progress
 * @param {ProgressState} state - Current progress state
 * @returns {string} Formatted ETA string
 */
function calculateETA(state) {
	const elapsed = Date.now() - state.startTime;

	let progress = 0;
	if (state.mode === 'animation') {
		progress = state.completedFrames.length / state.totalFrames;
	} else if (state.mode === 'singleframe') {
		progress = state.currentSample / state.totalSamples;
	}

	if (progress === 0) {
		return 'calculating...';
	}

	const totalEstimated = elapsed / progress;
	const remaining = totalEstimated - elapsed;

	return formatTime(remaining);
}

/**
 * Format milliseconds into human-readable time
 * @param {number} ms - Milliseconds
 * @returns {string} Formatted time string
 */
function formatTime(ms) {
	const seconds = Math.floor(ms / 1000);
	const minutes = Math.floor(seconds / 60);
	const hours = Math.floor(minutes / 60);

	if (hours > 0) {
		return `${hours}h ${minutes % 60}m`;
	} else if (minutes > 0) {
		return `${minutes}m ${seconds % 60}s`;
	} else {
		return `${seconds}s`;
	}
}

/**
 * Save progress state to cache.json
 * @param {ProgressState} state - Progress state to save
 * @returns {Promise<void>}
 */
async function saveProgress(state) {
	try {
		await writeFile(CACHE_JSON_PATH, JSON.stringify(state, null, 2));
	} catch (error) {
		log(`Warning: Failed to save progress: ${error.message}`);
	}
}

/**
 * Load progress state from cache.json
 * @returns {Promise<ProgressState|null>}
 */
export async function loadProgress() {
	try {
		if (!existsSync(CACHE_JSON_PATH)) {
			return null;
		}

		const data = await readFile(CACHE_JSON_PATH, 'utf-8');
		const state = JSON.parse(data);

		log('Loaded progress from cache.json');
		return state;
	} catch (error) {
		log(`Warning: Failed to load progress: ${error.message}`);
		return null;
	}
}

/**
 * Clean up progress cache
 * @returns {Promise<void>}
 */
export async function cleanupProgress() {
	try {
		if (existsSync(CACHE_JSON_PATH)) {
			await unlink(CACHE_JSON_PATH);
			log('Cleaned up cache.json');
		}
	} catch (error) {
		log(`Warning: Failed to cleanup progress: ${error.message}`);
	}
}

/**
 * Check if resume is possible
 * @param {ProgressState} state - Loaded progress state
 * @param {string} mode - Current render mode
 * @returns {boolean}
 */
export function canResume(state, mode) {
	if (!state || state.mode !== mode) {
		return false;
	}

	if (mode === 'animation') {
		return state.completedFrames && state.completedFrames.length > 0;
	} else if (mode === 'singleframe') {
		return state.currentSample > 0;
	}

	return false;
}

