import { spawn } from 'child_process';

/**
 * Wrapper around child_process.spawn that always runs commands via bash -c
 * @param {string} command - The command to execute
 * @param {object} options - Options to pass to spawn
 * @returns {Promise<{stdout: string, stderr: string, exitCode: number}>}
 */
export function execBash(command, options = {}) {
	return new Promise((resolve, reject) => {
		const child = spawn('bash', ['-c', command], {
			...options,
			stdio: ['ignore', 'pipe', 'pipe']
		});

		let stdout = '';
		let stderr = '';

		child.stdout.on('data', (data) => {
			stdout += data.toString();
		});

		child.stderr.on('data', (data) => {
			stderr += data.toString();
		});

		child.on('error', (error) => {
			reject(error);
		});

		child.on('close', (exitCode) => {
			resolve({
				stdout,
				stderr,
				exitCode
			});
		});
	});
}

/**
 * Execute a command with real-time output streaming
 * @param {string} command - The command to execute
 * @param {Function} onStdout - Callback for stdout data
 * @param {Function} onStderr - Callback for stderr data
 * @returns {Promise<number>} - Exit code
 */
export function execBashStream(command, onStdout, onStderr) {
	return new Promise((resolve, reject) => {
		const child = spawn('bash', ['-c', command], {
			stdio: ['ignore', 'pipe', 'pipe']
		});

		if (onStdout) {
			child.stdout.on('data', (data) => {
				onStdout(data.toString());
			});
		}

		if (onStderr) {
			child.stderr.on('data', (data) => {
				onStderr(data.toString());
			});
		}

		child.on('error', (error) => {
			reject(error);
		});

		child.on('close', (exitCode) => {
			resolve(exitCode);
		});
	});
}

