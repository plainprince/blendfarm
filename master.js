import { MasterNode } from './master-core.js';

/**
 * Start a master node
 * @param {string} blendPath - Path to .blend file
 * @param {Array<string>} slaveAddresses - Array of slave addresses
 * @param {number|null} specificFrame - Specific frame to render, or null for animation
 * @param {object} options - Additional options (encodeVideo, videoOutput, etc.)
 */
export async function startMaster(blendPath, slaveAddresses, specificFrame = null, options = {}) {
	const master = new MasterNode(blendPath, slaveAddresses, specificFrame, options);
	await master.start();
	return master;
}
