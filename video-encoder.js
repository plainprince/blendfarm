import ffmpeg from 'fluent-ffmpeg';
import { join } from 'path';
import { log } from './utils.js';

/**
 * Encode frames into video using FFmpeg
 * @param {object} options - Encoding options
 * @returns {Promise<string>} Path to output video
 */
export async function encodeVideo(options) {
  const {
    inputPattern,
    outputPath,
    frameRate = 24,
    crf = 17,
    preset = 'medium',
    pixelFormat = 'yuv420p10le'
  } = options;

  log('Starting video encoding with FFmpeg...');
  log(`Input: ${inputPattern}`);
  log(`Output: ${outputPath}`);
  log(`Settings: CRF=${crf}, Preset=${preset}, PixelFormat=${pixelFormat}`);

  return new Promise((resolve, reject) => {
    ffmpeg(inputPattern)
      .inputOptions([
        '-framerate', frameRate.toString()
      ])
      .outputOptions([
        '-c:v', 'libx264',           // H.264 codec
        '-profile:v', 'high10',      // 10-bit color depth profile
        '-crf', crf.toString(),      // Perceptually lossless quality (15-18 range)
        '-preset', preset,           // Encoding speed preset
        '-pix_fmt', pixelFormat,     // 10-bit pixel format for HDR
        '-movflags', '+faststart'    // Move moov atom to beginning for web streaming
      ])
      .format('mp4')                 // MPEG-4 container
      .output(outputPath)
      .on('start', (commandLine) => {
        log(`FFmpeg command: ${commandLine}`);
      })
      .on('progress', (progress) => {
        if (progress.percent) {
          log(`Encoding progress: ${Math.round(progress.percent)}%`);
        }
      })
      .on('end', () => {
        log(`Video encoding complete: ${outputPath}`);
        resolve(outputPath);
      })
      .on('error', (err, stdout, stderr) => {
        log(`FFmpeg error: ${err.message}`);
        if (stderr) {
          log(`FFmpeg stderr: ${stderr}`);
        }
        reject(new Error(`Video encoding failed: ${err.message}`));
      })
      .run();
  });
}

/**
 * Build input pattern from render directory
 * @param {string} renderDir - Directory containing frames
 * @param {string} pattern - Frame naming pattern (default: %04d.png)
 * @returns {string} Full input pattern path
 */
export function buildInputPattern(renderDir, pattern = '%04d.png') {
  return join(renderDir, pattern);
}

