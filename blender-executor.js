import { execBash } from './process-wrapper.js';
import { getBlenderExecutablePath, generateCachePath, log } from './utils.js';
import { existsSync } from 'fs';

/**
 * Extract metadata from a blend file
 * @param {string} blendPath - Path to .blend file
 * @returns {Promise<{frameStart: number, frameEnd: number, samples: number}>}
 */
export async function extractBlendMetadata(blendPath) {
	const blenderPath = await getBlenderExecutablePath();

	const pythonExpr = `
import bpy
import json
scn = bpy.context.scene
metadata = {
  'frameStart': scn.frame_start,
  'frameEnd': scn.frame_end,
  'samples': scn.cycles.samples if scn.render.engine == 'CYCLES' else scn.eevee.taa_render_samples
}
print('METADATA_JSON:' + json.dumps(metadata))
  `.trim();

	const command = `"${blenderPath}" -b "${blendPath}" --python-expr "${pythonExpr}"`;

	log(`Extracting metadata from: ${blendPath}`);

	try {
		const { stdout, stderr, exitCode } = await execBash(command);

		if (exitCode !== 0) {
			throw new Error(`Blender exited with code ${exitCode}: ${stderr}`);
		}

		// Find the JSON output in stdout
		const match = stdout.match(/METADATA_JSON:(\{.*\})/);
		if (!match) {
			throw new Error('Failed to extract metadata from Blender output');
		}

		const metadata = JSON.parse(match[1]);
		log(`Metadata: frames ${metadata.frameStart}-${metadata.frameEnd}, samples ${metadata.samples}`);

		return {
			frameStart: metadata.frameStart,
			frameEnd: metadata.frameEnd,
			samples: metadata.samples
		};
	} catch (error) {
		throw new Error(`Failed to extract blend metadata: ${error.message}`);
	}
}

/**
 * Build Blender render command
 * @param {object} options - Render options
 * @param {string} blenderPath - Path to Blender executable
 * @returns {string} Command string
 */
function buildRenderCommand(options, blenderPath) {
	const {
		blendPath,
		outputPath,
		frame,
		samples = 0,
		resolutionPercent = 0,
		renderEngine = '',
		scene = '',
		overwrite = true,
		placeholder = false
	} = options;

	let pythonExpr = 'import bpy; scn = bpy.context.scene; rnd = scn.render; ';

	// Set output format to PNG with specific settings
	pythonExpr += 'rnd.image_settings.file_format = "PNG"; ';
	pythonExpr += 'rnd.image_settings.color_mode = "RGBA"; ';
	pythonExpr += 'rnd.image_settings.color_depth = "16"; ';
	pythonExpr += 'rnd.image_settings.compression = 10; ';

	// Resolution percentage
	if (resolutionPercent > 0) {
		pythonExpr += `rnd.resolution_percentage = ${resolutionPercent}; `;
	}

	// Render engine
	if (renderEngine) {
		pythonExpr += `scn.render.engine = '${renderEngine}'; `;
	}

	// Samples (for both Cycles and Eevee)
	if (samples > 0) {
		pythonExpr += `scn.cycles.samples = ${samples}; `;
		pythonExpr += `scn.eevee.taa_render_samples = ${samples}; `;
	}

	// Overwrite and placeholder settings
	pythonExpr += `rnd.use_overwrite = ${overwrite ? 'True' : 'False'}; `;
	pythonExpr += `rnd.use_placeholder = ${placeholder ? 'True' : 'False'}; `;

	let command = `"${blenderPath}" -b "${blendPath}" -x 1`;

	// Add scene if specified
	if (scene) {
		command += ` -S "${scene}"`;
	}

	// Add output path
	command += ` -o "${outputPath}"`;

	// Add python expression
	command += ` --python-expr "${pythonExpr}"`;

	// Add frame
	command += ` -f ${frame}`;

	return command;
}

/**
 * Render a frame with Blender
 * @param {object} options - Render options
 * @returns {Promise<{path: string, duration: number}>} Path to rendered image and duration in ms
 */
export async function renderFrame(options) {
	const blenderPath = await getBlenderExecutablePath();

	const {
		blendPath,
		frame,
		samples,
		outputPath = null
	} = options;

	// Generate cache path if not provided
	const finalOutputPath = outputPath || generateCachePath(`frame_${frame}_samples_${samples}`);

	// Remove extension from output path as Blender adds it
	const outputPathWithoutExt = finalOutputPath.replace(/\.png$/, '');

	const command = buildRenderCommand({
		...options,
		outputPath: outputPathWithoutExt
	}, blenderPath);

	log(`Rendering frame ${frame} with ${samples} samples...`);

	const startTime = Date.now();

	try {
		const { stdout, stderr, exitCode } = await execBash(command);

		const duration = Date.now() - startTime;

		if (exitCode !== 0) {
			throw new Error(`Blender render failed with code ${exitCode}: ${stderr}`);
		}

		// Blender appends frame number to output, so we need to construct the actual path
		const actualOutputPath = `${outputPathWithoutExt}${String(frame).padStart(4, '0')}.png`;

		if (!existsSync(actualOutputPath)) {
			throw new Error(`Rendered file not found at ${actualOutputPath}`);
		}

		log(`Render complete: ${actualOutputPath} (${duration}ms)`);

		return {
			path: actualOutputPath,
			duration
		};
	} catch (error) {
		throw new Error(`Failed to render frame: ${error.message}`);
	}
}

/**
 * Render a single sample for benchmarking
 * @param {string} blendPath - Path to .blend file
 * @param {number} frame - Frame number to render
 * @returns {Promise<{path: string, duration: number}>}
 */
export async function renderBenchmark(blendPath, frame) {
	return renderFrame({
		blendPath,
		frame,
		samples: 1,
		overwrite: true,
		placeholder: false
	});
}
