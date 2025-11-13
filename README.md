# Blender Farm

A distributed Blender render farm with performance-based sample allocation. This tool allows you to render Blender projects across multiple machines, automatically distributing work based on each node's performance.

## Features

- **Performance-Based Distribution**: Automatically benchmarks slave nodes and distributes samples proportionally
- **Single Frame & Animation Support**: Render individual frames or entire animations
- **WebSocket Communication**: Real-time bidirectional communication with ping/pong keepalive
- **Sample Compositing**: Averages multiple sample renders for optimal quality
- **Headless Rendering**: Runs Blender in background mode without GUI
- **FFmpeg Video Encoding**: Automatic H.264 HDR video generation from animation frames
- **Progress Tracking**: Real-time progress with ETA and resume capability
- **Automatic Cache Cleanup**: Slaves auto-delete cache files after each render
- **Crash Recovery**: Master automatically recovers from slave errors and timeouts
- **Output Protection**: Prevents accidental overwrites with automatic backups
- **Environment Configuration**: Load settings from .env files
- **Automatic Blender Download**: Download and manage Blender versions automatically
- **No Shared Filesystem Required**: Master transfers .blend files to all slaves via WebSocket

## Installation

```bash
bun install
```

## Usage

The farm consists of two types of nodes: **Master** and **Slave**.

**Key Architecture**: Slaves are servers that masters connect to. This allows slaves to work with different masters over time.

### Slave Node (Start First)

Slave nodes run as WebSocket servers, waiting for master connections.

**First Time Setup** (Blender will be downloaded automatically):
```bash
bun run index.js --slave --port 3001 --download-blender
```

**Subsequent Runs**:
```bash
bun run index.js --slave --port 3001
```

Start multiple slaves on different ports:

```bash
# Terminal 1
bun run index.js --slave --port 3001

# Terminal 2
bun run index.js --slave --port 3002

# Terminal 3 (different machine)
bun run index.js --slave --port 3001
```

**Note**: Slaves need Blender installed. The `--download-blender` flag will automatically download the latest version or you can specify a version: `--download-blender 4.5.4`

### Master Node (Start After Slaves)

The master node connects to slave servers, coordinates rendering, and composites results.

#### Single Frame Render

```bash
bun run index.js --master \
  --blend /path/to/file.blend \
  --frame 27 \
  --slaves localhost:3001,localhost:3002
```

This will:
1. Connect to all slave servers
2. Transfer .blend file to each slave (base64 encoded via WebSocket)
3. Benchmark each slave with a 1-sample render
4. Calculate performance metrics (1000000/ms)
5. Distribute remaining samples proportionally
6. Composite all results into `render/main.png`
7. Slaves automatically cleanup cached .blend and render files

#### Animation Render

```bash
bun run index.js --master \
  --blend /path/to/file.blend \
  --slaves localhost:3001,localhost:3002
```

This will:
1. Connect to all slave servers
2. Transfer .blend file to each slave (base64 encoded via WebSocket)
3. Extract frame range from .blend file
4. Distribute frames round-robin to available slaves
5. Save each frame as `render/####.png`
6. Slaves automatically cleanup cached .blend and render files

#### Animation with Video Encoding

```bash
bun run index.js --master \
  --blend /path/to/file.blend \
  --slaves localhost:3001,localhost:3002 \
  --encode-video \
  --output render/animation.mp4
```

Automatically encodes rendered frames into H.264 HDR video with:
- 10-bit color depth (high10 profile)
- Perceptually lossless quality (CRF 17)
- Fast start for web streaming
- MPEG-4 container

## Architecture

### Files

- `index.js` - CLI entry point with commander
- `master.js` / `master-core.js` - Master node implementation
- `master-singleframe.js` - Single frame rendering logic
- `master-animation.js` - Animation rendering logic
- `master-messages.js` - WebSocket message handlers
- `slave.js` - Slave node implementation (WebSocket server)
- `slave-handlers.js` - Slave job handlers (SYNC, JOB, FINISH)
- `blender-executor.js` - Blender command builder & executor
- `blender-resolver.js` - Blender path detection and resolution
- `blender-downloader.js` - Automatic Blender download and installation
- `process-wrapper.js` - child_process wrapper for bash -c execution
- `image-compositor.js` - Sample averaging using sharp
- `video-encoder.js` - FFmpeg video encoding wrapper
- `progress-tracker.js` - Progress tracking and resume logic
- `quality-presets.js` - Video encoding preset definitions
- `utils.js` - Shared utilities and message types

### Directories

- `cache/` - Temporary render outputs (auto-created, auto-cleaned)
- `render/` - Final composited results (auto-created)
- `blender/` - Downloaded Blender versions (auto-created on first download)

### Communication Protocol

WebSocket messages with JSON format:

- `PING/PONG` - Keepalive (every 5 seconds)
- `SLAVE_READY` - Slave announces readiness
- `SYNC` - Master transfers .blend file to slaves (base64 encoded via WebSocket)
- `SYNC_COMPLETE` - Slave confirms .blend file saved to cache
- `JOB` - Master sends render job to slave
- `BENCHMARK_COMPLETE` - Slave returns benchmark result (with base64 image)
- `RESULT` - Slave returns rendered image (base64 encoded)
- `FINISH` - Master signals render completion, slaves cleanup cached files
- `ERROR` - Error notification

## Configuration

### Environment Variables

Use `.env` files for easy configuration:

```bash
# Create .env file
echo "BLENDER_PATH=/Applications/Blender.app/Contents/MacOS/Blender" > .env

# Load it when starting
bun run index.js --slave --port 3001 --dotenv-path .env
```

**Blender Path Resolution** (in order of priority):
1. Downloaded versions in `blender/` directory (highest priority)
2. `BLENDER_PATH` environment variable
3. Default system paths:
   - macOS: `/Applications/Blender.app/Contents/MacOS/Blender`
   - Windows: `C:\Program Files\Blender Foundation\Blender\blender.exe`
   - Linux: `/usr/bin/blender` or `/usr/local/bin/blender`

### Render Settings

The farm automatically configures:
- PNG format (16-bit RGBA)
- 10% compression
- 72 DPI resolution
- Samples from .blend file

### Video Encoding Settings

Customize video output with flags:
- `--video-crf <number>`: Quality (15-23, lower = better, default: 17)
- `--video-preset <name>`: Speed preset (ultrafast to veryslow, default: medium)
- `--output <path>`: Custom output path (default: render/animation.mp4)

Available presets: ultrafast, superfast, veryfast, faster, fast, medium, slow, slower, veryslow

## Example Workflow

1. Start slave nodes first (in separate terminals):
```bash
# Terminal 1
bun run index.js --slave --port 3001

# Terminal 2
bun run index.js --slave --port 3002

# Terminal 3
bun run index.js --slave --port 3003
```

2. Start master node (connects to slaves):
```bash
bun run index.js --master \
  --blend /Volumes/Extreme\ Pro/blender/crystal.blend \
  --frame 27 \
  --slaves localhost:3001,localhost:3002,localhost:3003
```

3. Watch the logs as:
   - Master connects to all slaves
   - Master transfers .blend file to each slave (base64 via WebSocket)
   - Slaves save .blend file to cache directory
   - Benchmark phase executes (1 sample per slave)
   - Performance metrics calculated
   - Samples distributed proportionally
   - Renders complete in parallel
   - Images composited by master
   - Slaves cleanup cached render files immediately
   - Master sends FINISH message
   - Slaves cleanup cached .blend files

4. Find your result in `render/main.png`

5. Slaves remain running and can be reused by another master!

## Advanced Features

### Progress Tracking & Resume

Renders automatically save progress to `render/cache.json`:

```bash
# Start a render
bun run index.js --master --blend project.blend --slaves localhost:3001,localhost:3002

# If interrupted, resume from where it left off
bun run index.js --master --blend project.blend --slaves localhost:3001,localhost:3002 --resume
```

Progress includes:
- Current frame/sample being rendered
- Completion percentage
- ETA calculation
- No node/slave information (portable across different farm configurations)

### Output Protection

Prevent accidental overwrites:

```bash
# Backs up existing render/ files to render_<timestamp>/
bun run index.js --master --blend project.blend --slaves localhost:3001,localhost:3002

# Skip backup and overwrite directly
bun run index.js --master --blend project.blend --slaves localhost:3001,localhost:3002 --overwrite
```

### Crash Recovery

Master automatically handles slave failures:
- Tracks errors per slave (up to 3)
- Tracks timeouts per slave (30s, up to 3)
- After threshold: cleans cache and resets state
- Ready for new render job immediately

### Automatic Cache Cleanup

Slaves automatically delete cached files:
- Rendered images: After sending to master
- Blend files: When master finishes or disconnects
- On error: Cleanup partial renders
- Cache directory stays clean between renders

## Performance Notes

- **Benchmarking**: Each slave renders 1 sample to measure performance
- **Metric Calculation**: `performance = round(1000000 / milliseconds)`
- **Sample Distribution**: Higher performance = more samples
- **Animation**: No benchmarking; frames distributed round-robin
- **Progress Updates**: Real-time with percentage and ETA
- **Failure Handling**: 
  - Single frame: Redistributes work to remaining slaves
  - Animation: Stops render on slave disconnect
  - Crash recovery: Automatic cleanup after 3 errors/timeouts

## CLI Reference

### Master Options

```bash
bun run index.js --master [options]

Required:
  --blend <path>              Path to .blend file
  --slaves <list>             Comma-separated slave addresses (e.g., "localhost:3001,192.168.1.100:3001")

Optional:
  --frame <number>            Specific frame to render (omit for animation)
  --encode-video              Encode animation to video (animation mode only)
  --output <path>             Video output path (default: render/animation.mp4)
  --video-crf <number>        Video quality, lower = better (default: 17)
  --video-preset <name>       Encoding preset (default: medium)
  --overwrite                 Overwrite existing output without backup
  --resume                    Resume from previous render progress
  --dotenv-path <path>        Load environment variables from .env file
```

### Slave Options

```bash
bun run index.js --slave [options]

Optional:
  --port <number>             Server port (default: 3000)
  --download-blender [ver]    Download Blender version (default: latest)
  --dotenv-path <path>        Load environment variables from .env file
```

**Note**: The `--download-blender` flag can be used with or without a version number:
- `--download-blender` - Downloads latest version
- `--download-blender 4.5.4` - Downloads specific version

## Requirements

- Bun runtime
- Blender installed and accessible (or use `--download-blender` to auto-install)
- FFmpeg installed (for video encoding only)
- Network connectivity between master and slaves

**Note**: No shared filesystem required! The master automatically transfers .blend files to all slaves via WebSocket.

### Blender Installation Options

1. **Auto-download** (recommended for slaves):
   ```bash
   bun run index.js --slave --port 3001 --download-blender
   ```

2. **Manual installation**:
   - Set `BLENDER_PATH` environment variable
   - Install to default system location
   - Install via system package manager

3. **Multiple versions**:
   - Downloaded versions are stored in `blender/` directory
   - Each version is kept separate (e.g., `blender/4.5.4/`)
   - Slaves automatically use the latest downloaded version

## License

GPLv3

