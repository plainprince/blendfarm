import sharp from 'sharp';
import { log } from './utils.js';

/**
 * Average two images pixel by pixel (using Buffer data)
 * @param {Buffer} buffer1 - Buffer containing first image data
 * @param {Buffer} buffer2 - Buffer containing second image data
 * @returns {Promise<Buffer>} Buffer containing averaged image
 */
async function averageTwoImages(buffer1, buffer2) {
	// Load both images from buffers
	const img1 = sharp(buffer1);
	const img2 = sharp(buffer2);

	// Get metadata to ensure dimensions match
	const meta1 = await img1.metadata();
	const meta2 = await img2.metadata();

	if (meta1.width !== meta2.width || meta1.height !== meta2.height) {
		throw new Error('Image dimensions do not match');
	}

	// Get raw pixel data
	const raw1 = await img1.raw().toBuffer();
	const raw2 = await img2.raw().toBuffer();

	// Average pixel values
	const averaged = Buffer.alloc(raw1.length);
	for (let i = 0; i < raw1.length; i++) {
		averaged[i] = Math.round((raw1[i] + raw2[i]) / 2);
	}

	// Create new image from averaged data
	const result = await sharp(averaged, {
		raw: {
			width: meta1.width,
			height: meta1.height,
			channels: meta1.channels
		}
	})
		.png({
			compressionLevel: 1,
			palette: false,
			quality: 100,
			effort: 1
		})
		.toBuffer();

	return result;
}

/**
 * Composite multiple images by iteratively averaging them (using Buffer data)
 * @param {Array<Buffer>} imageBuffers - Buffers containing image data to composite
 * @returns {Promise<Buffer>} Buffer containing final composited image
 */
export async function compositeImages(imageBuffers) {
	if (imageBuffers.length === 0) {
		throw new Error('No images to composite');
	}

	if (imageBuffers.length === 1) {
		// Only one image, return it
		log('Single image, no compositing needed');
		return imageBuffers[0];
	}

	log(`Compositing ${imageBuffers.length} images...`);

	// Work with a copy of the array
	let currentImages = [...imageBuffers];

	// Iteratively average pairs until we have one image
	while (currentImages.length > 1) {
		const nextRound = [];

		// Process pairs
		for (let i = 0; i < currentImages.length; i += 2) {
			if (i + 1 < currentImages.length) {
				// We have a pair, average them
				const averaged = await averageTwoImages(currentImages[i], currentImages[i + 1]);
				nextRound.push(averaged);
			} else {
				// Odd one out, carry forward to next round
				nextRound.push(currentImages[i]);
			}
		}

		currentImages = nextRound;
	}

	log(`Compositing complete`);
	return currentImages[0];
}

/**
 * Composite images with proper PNG settings (using Buffer data)
 * @param {Array<Buffer>} imageBuffers - Buffers containing image data to composite
 * @param {string} outputPath - Path for final composited image
 * @returns {Promise<string>} Path to final composited image
 */
export async function compositeFinalImage(imageBuffers, outputPath) {
	// Composite all images into a single buffer
	const compositedBuffer = await compositeImages(imageBuffers);

	// Apply final PNG settings: 16-bit RGBA, 10% compression
	await sharp(compositedBuffer)
		.png({
			compressionLevel: 1, // 0-9, lower = less compression
			palette: false,
			quality: 100,
			effort: 1
		})
		.withMetadata({
			density: 72
		})
		.toFile(outputPath);

	return outputPath;
}

