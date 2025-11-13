import https from 'https';
import { createWriteStream, existsSync } from 'fs';
import { mkdir, rm, readdir } from 'fs/promises';
import { join, dirname } from 'path';
import { execBash } from './process-wrapper.js';
import { log } from './utils.js';

const __dirname = dirname(import.meta.path);
const BLENDER_DIR = join(__dirname, 'blender');

/**
 * Fetch latest Blender version by checking release directories
 * @returns {Promise<string>} Version string (e.g., "4.5.4")
 */
export async function getLatestVersion() {
	return new Promise((resolve, reject) => {
		log('Detecting latest Blender version from release directories...');
		
		// Check known recent versions directly
		const versionsToCheck = Array.from({length: 100}, (_, i) => (4 + i / 10).toFixed(1));
		
		let checkedCount = 0;
		const foundVersions = [];
		
		function checkNext() {
			if (checkedCount >= versionsToCheck.length) {
				if (foundVersions.length > 0) {
					// Sort and return latest
					foundVersions.sort((a, b) => {
						const aParts = a.split('.').map(Number);
						const bParts = b.split('.').map(Number);
						for (let i = 0; i < 3; i++) {
							if (aParts[i] !== bParts[i]) {
								return bParts[i] - aParts[i];
							}
						}
						return 0;
					});
					log(`Latest version detected: ${foundVersions[0]}`);
					resolve(foundVersions[0]);
				} else {
					reject(new Error('Could not detect latest Blender version. Try specifying manually: --download-blender 4.5.4'));
				}
				return;
			}
			
			const majorMinor = versionsToCheck[checkedCount++];
			const url = `https://download.blender.org/release/Blender${majorMinor}/`;
			
			https.get(url, (res) => {
				let data = '';
				
				if (res.statusCode === 200) {
					res.on('data', chunk => data += chunk);
					res.on('end', () => {
						// Find all version files
						const matches = data.matchAll(/blender-(\d+\.\d+\.\d+)-/g);
						for (const match of matches) {
							const version = match[1];
							if (!foundVersions.includes(version)) {
								foundVersions.push(version);
							}
						}
						checkNext();
					});
				} else {
					checkNext();
				}
			}).on('error', () => checkNext());
		}
		
		checkNext();
	});
}

/**
 * Construct download URL based on version and platform
 * @param {string} version - Blender version
 * @param {string} platform - OS platform
 * @returns {string} Download URL
 */
export function getDownloadUrl(version, platform = process.platform) {
	const majorMinor = version.split('.').slice(0, 2).join('.');
	const baseUrl = `https://download.blender.org/release/Blender${majorMinor}`;

	if (platform === 'darwin') {
		const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
		return `${baseUrl}/blender-${version}-macos-${arch}.dmg`;
	} else if (platform === 'win32') {
		return `${baseUrl}/blender-${version}-windows-x64.zip`;
	} else if (platform === 'linux') {
		return `${baseUrl}/blender-${version}-linux-x64.tar.xz`;
	}
	throw new Error(`Unsupported platform: ${platform}`);
}

/**
 * Download file with progress reporting
 * @param {string} url - Download URL
 * @param {string} destPath - Destination path
 * @returns {Promise<void>}
 */
export async function downloadFile(url, destPath) {
	await mkdir(dirname(destPath), { recursive: true });

	return new Promise((resolve, reject) => {
		log(`Downloading from: ${url}`);

		https.get(url, (response) => {
			if (response.statusCode === 302 || response.statusCode === 301) {
				// Follow redirect
				return https.get(response.headers.location, handleResponse).on('error', reject);
			}
			handleResponse(response);
		}).on('error', reject);

		function handleResponse(response) {
			if (response.statusCode !== 200) {
				reject(new Error(`Download failed with status ${response.statusCode}`));
				return;
			}

			const totalSize = parseInt(response.headers['content-length'], 10);
			let downloaded = 0;
			let lastPercent = 0;

			const file = createWriteStream(destPath);

			response.on('data', (chunk) => {
				downloaded += chunk.length;
				const percent = Math.floor((downloaded / totalSize) * 100);
				if (percent !== lastPercent && percent % 10 === 0) {
					log(`Download progress: ${percent}% (${(downloaded / 1024 / 1024).toFixed(1)}MB / ${(totalSize / 1024 / 1024).toFixed(1)}MB)`);
					lastPercent = percent;
				}
			});

			response.pipe(file);

			file.on('finish', () => {
				file.close();
				log(`Download complete: ${destPath}`);
				resolve();
			});

			file.on('error', (err) => {
				file.close();
				reject(err);
			});
		}
	});
}

/**
 * Extract Blender archive based on platform
 * @param {string} archivePath - Path to downloaded archive
 * @param {string} version - Blender version
 * @returns {Promise<string>} Path to extracted Blender
 */
export async function extractBlender(archivePath, version) {
	const targetDir = join(BLENDER_DIR, version);
	await mkdir(targetDir, { recursive: true });

	const platform = process.platform;

	if (platform === 'darwin') {
		log('Mounting DMG...');
		const mountPoint = '/Volumes/Blender';

		try {
			// Attach DMG
			await execBash(`hdiutil attach "${archivePath}" -mountpoint "${mountPoint}"`);

			// Find Blender.app in mounted volume
			const files = await readdir(mountPoint);
			const blenderApp = files.find(f => f.endsWith('.app'));

			if (!blenderApp) {
				throw new Error('Blender.app not found in DMG');
			}

			log(`Copying ${blenderApp} to ${targetDir}...`);
			await execBash(`cp -R "${join(mountPoint, blenderApp)}" "${targetDir}/"`);

			// Detach DMG
			await execBash(`hdiutil detach "${mountPoint}"`);

			log('Extraction complete');
			return join(targetDir, blenderApp, 'Contents', 'MacOS', 'Blender');
		} catch (error) {
			// Try to detach even if copy failed
			try {
				await execBash(`hdiutil detach "${mountPoint}" -force`);
			} catch { }
			throw error;
		}
	} else if (platform === 'win32') {
		log('Extracting ZIP...');
		// Use tar which is available on Windows 10+
		await execBash(`tar -xf "${archivePath}" -C "${targetDir}"`);

		// Find blender.exe in extracted directory
		const files = await readdir(targetDir);
		const blenderDir = files.find(f => f.toLowerCase().includes('blender'));

		if (blenderDir) {
			const blenderExe = join(targetDir, blenderDir, 'blender.exe');
			if (existsSync(blenderExe)) {
				log('Extraction complete');
				return blenderExe;
			}
		}

		throw new Error('blender.exe not found in extracted archive');
	} else if (platform === 'linux') {
		log('Extracting tar.xz...');
		await execBash(`tar -xJf "${archivePath}" -C "${targetDir}"`);

		// Find blender executable in extracted directory
		const files = await readdir(targetDir);
		const blenderDir = files.find(f => f.toLowerCase().includes('blender'));

		if (blenderDir) {
			const blenderBin = join(targetDir, blenderDir, 'blender');
			if (existsSync(blenderBin)) {
				log('Extraction complete');
				return blenderBin;
			}
		}

		throw new Error('blender executable not found in extracted archive');
	}

	throw new Error(`Unsupported platform: ${platform}`);
}

/**
 * Ensure Blender is installed, download if needed
 * @param {string} version - Version to install ('latest' or specific version)
 * @returns {Promise<string>} Path to Blender executable
 */
export async function ensureBlenderInstalled(version = 'latest') {
	// Resolve 'latest' to actual version
	if (version === 'latest') {
		log('Fetching latest Blender version...');
		version = await getLatestVersion();
		log(`Latest version: ${version}`);
	}

	// Check if already installed
	const targetDir = join(BLENDER_DIR, version);
	if (existsSync(targetDir)) {
		log(`Blender ${version} already installed at ${targetDir}`);
		// Find the executable path in the installed directory
		const platform = process.platform;
		if (platform === 'darwin') {
			const appPath = join(targetDir, 'Blender.app', 'Contents', 'MacOS', 'Blender');
			if (existsSync(appPath)) return appPath;
		} else if (platform === 'win32') {
			const entries = await readdir(targetDir, { withFileTypes: true });
			for (const entry of entries) {
				if (entry.isDirectory()) {
					const exePath = join(targetDir, entry.name, 'blender.exe');
					if (existsSync(exePath)) return exePath;
				}
			}
		} else if (platform === 'linux') {
			const entries = await readdir(targetDir, { withFileTypes: true });
			for (const entry of entries) {
				if (entry.isDirectory()) {
					const binPath = join(targetDir, entry.name, 'blender');
					if (existsSync(binPath)) return binPath;
				}
			}
		}
		// Fallback to directory if executable not found (shouldn't happen)
		return targetDir;
	}

	// Download
	const url = getDownloadUrl(version);
	const ext = process.platform === 'darwin' ? 'dmg' :
		process.platform === 'win32' ? 'zip' : 'tar.xz';
	const archivePath = join(BLENDER_DIR, `blender-${version}.${ext}`);

	await downloadFile(url, archivePath);

	// Extract
	const blenderPath = await extractBlender(archivePath, version);

	// Clean up archive
	log('Cleaning up downloaded archive...');
	await rm(archivePath, { force: true });

	log(`Blender ${version} installed successfully!`);
	log(`Executable: ${blenderPath}`);

	return blenderPath;
}

