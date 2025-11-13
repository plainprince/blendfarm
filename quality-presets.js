/**
 * FFmpeg encoding presets with predefined settings
 */

/**
 * Get preset configuration
 * @param {string} presetName - Name of the preset
 * @returns {object|null} Preset configuration or null if not found
 */
export function getPreset(presetName) {
	const presets = {
		// Ultrafast: fastest encoding, larger file size
		ultrafast: {
			preset: 'ultrafast',
			crf: 23,
			description: 'Fastest encoding speed, larger file size'
		},

		// Superfast: very fast encoding
		superfast: {
			preset: 'superfast',
			crf: 23,
			description: 'Very fast encoding'
		},

		// Veryfast: fast encoding
		veryfast: {
			preset: 'veryfast',
			crf: 20,
			description: 'Fast encoding with good quality'
		},

		// Faster: faster than medium
		faster: {
			preset: 'faster',
			crf: 20,
			description: 'Faster encoding'
		},

		// Fast: reasonably fast
		fast: {
			preset: 'fast',
			crf: 18,
			description: 'Reasonably fast encoding'
		},

		// Medium: default balanced preset (good speed and quality)
		medium: {
			preset: 'medium',
			crf: 17,
			description: 'Balanced encoding speed and quality (default)'
		},

		// Slow: slower encoding, better compression
		slow: {
			preset: 'slow',
			crf: 15,
			description: 'Slower encoding with better compression'
		},

		// Slower: very slow encoding
		slower: {
			preset: 'slower',
			crf: 15,
			description: 'Very slow encoding, excellent compression'
		},

		// Veryslow: extremely slow but best compression
		veryslow: {
			preset: 'veryslow',
			crf: 15,
			description: 'Extremely slow encoding, best compression'
		}
	};

	const preset = presets[presetName.toLowerCase()];
	if (!preset) {
		return null;
	}

	return preset;
}

/**
 * List all available presets
 * @returns {Array<{name: string, description: string}>}
 */
export function listPresets() {
	return [
		{ name: 'ultrafast', description: 'Fastest encoding speed, larger file size' },
		{ name: 'superfast', description: 'Very fast encoding' },
		{ name: 'veryfast', description: 'Fast encoding with good quality' },
		{ name: 'faster', description: 'Faster encoding' },
		{ name: 'fast', description: 'Reasonably fast encoding' },
		{ name: 'medium', description: 'Balanced encoding speed and quality (default)' },
		{ name: 'slow', description: 'Slower encoding with better compression' },
		{ name: 'slower', description: 'Very slow encoding, excellent compression' },
		{ name: 'veryslow', description: 'Extremely slow encoding, best compression' }
	];
}

/**
 * Validate preset name
 * @param {string} presetName - Name to validate
 * @returns {boolean}
 */
export function isValidPreset(presetName) {
	return getPreset(presetName) !== null;
}

