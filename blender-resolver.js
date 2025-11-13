import { join, dirname } from 'path';
import { existsSync } from 'fs';
import { readdir } from 'fs/promises';

const __dirname = dirname(import.meta.path);
const BLENDER_DIR = join(__dirname, 'blender');

/**
 * Find all installed Blender versions
 * @returns {Promise<Array<{version: string, path: string}>>}
 */
export async function findInstalledBlender() {
	if (!existsSync(BLENDER_DIR)) {
		return [];
	}

	const versions = [];
	const entries = await readdir(BLENDER_DIR, { withFileTypes: true });

	for (const entry of entries) {
		if (entry.isDirectory()) {
			const versionDir = join(BLENDER_DIR, entry.name);
			const execPath = getBlenderExecutableInDir(versionDir);

			if (execPath && existsSync(execPath)) {
				versions.push({
					version: entry.name,
					path: execPath
				});
			}
		}
	}

	return versions;
}

/**
 * Get Blender executable path in a specific directory
 * @param {string} dir - Directory to search
 * @returns {string|null} Path to executable or null
 */
function getBlenderExecutableInDir(dir) {
	const platform = process.platform;

	if (platform === 'darwin') {
		// Look for Blender.app/Contents/MacOS/Blender
		const appPath = join(dir, 'Blender.app', 'Contents', 'MacOS', 'Blender');
		if (existsSync(appPath)) return appPath;
	} else if (platform === 'win32') {
		// Look for blender.exe in subdirectory
		try {
			const entries = require('fs').readdirSync(dir, { withFileTypes: true });
			for (const entry of entries) {
				if (entry.isDirectory()) {
					const exePath = join(dir, entry.name, 'blender.exe');
					if (existsSync(exePath)) return exePath;
				}
			}
			// Also check directly in dir
			const directPath = join(dir, 'blender.exe');
			if (existsSync(directPath)) return directPath;
		} catch {}
	} else if (platform === 'linux') {
		// Look for blender executable in subdirectory
		try {
			const entries = require('fs').readdirSync(dir, { withFileTypes: true });
			for (const entry of entries) {
				if (entry.isDirectory()) {
					const binPath = join(dir, entry.name, 'blender');
					if (existsSync(binPath)) return binPath;
				}
			}
			// Also check directly in dir
			const directPath = join(dir, 'blender');
			if (existsSync(directPath)) return directPath;
		} catch {}
	}

	return null;
}

/**
 * Get Blender executable path
 * @returns {string|null} Path to Blender executable or null
 */
export async function getBlenderPath() {
	// 1. Check for installed versions in blender directory
	const installed = await findInstalledBlender();
	if (installed.length > 0) {
		return installed[installed.length - 1].path;
	}

	// 2. Check BLENDER_PATH environment variable
	if (process.env.BLENDER_PATH && existsSync(process.env.BLENDER_PATH)) {
		return process.env.BLENDER_PATH;
	}

	// 3. Check default system paths
	const defaultPaths = [];
	if (process.platform === 'darwin') {
		defaultPaths.push('/Applications/Blender.app/Contents/MacOS/Blender');
	} else if (process.platform === 'win32') {
		defaultPaths.push('C:\\Program Files\\Blender Foundation\\Blender\\blender.exe');
	} else if (process.platform === 'linux') {
		defaultPaths.push('/usr/bin/blender');
		defaultPaths.push('/usr/local/bin/blender');
	}

	for (const path of defaultPaths) {
		if (existsSync(path)) {
			return path;
		}
	}

	return null;
}
