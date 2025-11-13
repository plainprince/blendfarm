# Architecture Overview

**Key Design**: Slaves are WebSocket servers, masters are clients that connect to them. This allows slaves to work with different masters over time without needing reconfiguration.

## Project Structure

All JavaScript files are under 400 lines. The codebase is split into logical, single-responsibility modules.

### Core Files (15 JS files)

#### Entry Point
- **index.js** (232 lines) - CLI entry point with commander, argument parsing, mode selection, Blender installation check

#### Master Node (4 files)
- **master.js** (15 lines) - Master entry point, starts MasterNode
- **master-core.js** (307 lines) - Main MasterNode class, job management, coordination, crash recovery
- **master-singleframe.js** (153 lines) - Single frame rendering with benchmarking and sample distribution
- **master-animation.js** (170 lines) - Animation rendering with round-robin distribution and video encoding
- **master-messages.js** (125 lines) - WebSocket message handlers (SLAVE_READY, SYNC_COMPLETE, BENCHMARK_COMPLETE, RESULT, ERROR)

#### Slave Node (2 files)
- **slave.js** (179 lines) - SlaveNode class, WebSocket server, connection management
- **slave-handlers.js** (146 lines) - Job execution handlers (SYNC, JOB, FINISH)

#### Blender Integration (3 files)
- **blender-executor.js** (193 lines) - Blender command builder, metadata extraction, rendering
- **blender-resolver.js** (117 lines) - Blender path detection and resolution (local, env, system)
- **blender-downloader.js** (365 lines) - Automatic Blender download, extraction, installation

#### Utilities & Services (5 files)
- **utils.js** (229 lines) - Shared utilities, message types, helper functions, file operations
- **process-wrapper.js** (76 lines) - child_process wrapper for bash -c execution
- **image-compositor.js** (122 lines) - Sample averaging using sharp library
- **video-encoder.js** (73 lines) - FFmpeg video encoding wrapper
- **progress-tracker.js** (201 lines) - Progress tracking, ETA calculation, resume logic
- **quality-presets.js** (111 lines) - Video encoding preset definitions

### Directories
- **cache/** - Temporary render outputs (auto-created, auto-cleaned by slaves)
- **render/** - Final composited results (auto-created, contains cache.json for resume)
- **blender/** - Downloaded Blender versions (auto-created on first download)

---

## Architecture Patterns

### Separation of Concerns

1. **Connection Layer** (master-core.js, slave.js)
   - WebSocket management (slaves are servers, masters are clients)
   - Ping/pong keepalive (5s interval)
   - Connection state tracking

2. **Message Handling** (master-messages.js, slave-handlers.js)
   - Protocol implementation
   - Event handlers
   - Base64 file transfer (blend files and images)
   - Error handling

3. **Business Logic** (master-singleframe.js, master-animation.js)
   - Benchmarking algorithm (1 sample per slave)
   - Sample distribution (proportional to performance)
   - Frame scheduling (round-robin)
   - Progress tracking with ETA
   - Resume capability

4. **Blender Integration** (blender-executor.js, blender-resolver.js, blender-downloader.js)
   - Automatic Blender download and installation
   - Path resolution (local > env > system)
   - Metadata extraction
   - Command building and execution

5. **External Services** (image-compositor.js, video-encoder.js, process-wrapper.js)
   - Image compositing (pixel averaging using sharp)
   - Video encoding (FFmpeg with H.264 HDR)
   - Bash command execution wrapper
   - File I/O and cleanup

### Communication Protocol

```
Master (WebSocket Client)
  ↕ JSON Messages
Slave (WebSocket Server)
```

**Note**: Slaves run as servers, masters connect as clients to each slave.

**Message Types:**
- `PING/PONG` - Keepalive (5s interval)
- `SLAVE_READY` - Slave announces availability
- `SYNC` - Master sends .blend file (base64 encoded, can be 100s of MB)
- `SYNC_COMPLETE` - Slave confirms .blend file saved to cache
- `JOB` - Master sends render job (frame, samples, isBenchmark flag)
- `BENCHMARK_COMPLETE` - Slave returns benchmark result (duration + base64 image)
- `RESULT` - Slave returns rendered image (base64 encoded)
- `FINISH` - Master signals completion, slaves cleanup cached files
- `ERROR` - Error notification with job context

### Rendering Workflows

#### Single Frame Mode
```
1. Master extracts metadata from .blend file (samples, frame range)
2. Master connects to all slave servers
3. Slaves send SLAVE_READY
4. Master sends SYNC with base64 .blend file to each slave
5. Slaves save .blend to cache directory and send SYNC_COMPLETE
6. Benchmark Phase:
   - Master sends JOB (1 sample, isBenchmark=true) to each slave
   - Slaves render and return BENCHMARK_COMPLETE (duration + image)
   - Master calculates performance: round(1000000 / ms)
7. Sample Distribution:
   - Remaining samples distributed proportionally
   - Higher performance = more samples
8. Render Phase:
   - Master sends JOB to each slave with allocated samples
   - Slaves render in parallel and return RESULT (image as base64)
   - Slaves delete cached render files immediately
9. Compositing:
   - Master averages all images pixel-by-pixel
   - Saves final result to render/main.png
10. Cleanup:
    - Master sends FINISH to all slaves
    - Slaves delete cached .blend files
    - Master disconnects
```

#### Animation Mode
```
1. Master extracts metadata from .blend file (frame range)
2. Master connects to all slave servers
3. Slaves send SLAVE_READY
4. Master sends SYNC with base64 .blend file to each slave
5. Slaves save .blend to cache directory and send SYNC_COMPLETE
6. Frame Distribution (Round-Robin):
   - Frames distributed to available slaves
   - Multiple frames render in parallel
   - As slaves complete, new frames assigned
7. Frame Completion:
   - Slaves return RESULT (image as base64)
   - Master saves each frame as render/####.png
   - Slaves delete cached render files immediately
8. Optional Video Encoding:
   - After all frames complete, master encodes to H.264 HDR
   - Uses FFmpeg with configurable CRF and preset
9. Cleanup:
   - Master sends FINISH to all slaves
   - Slaves delete cached .blend files
   - Master disconnects
```

### Performance Optimization

1. **Benchmarking**: Each slave renders 1 sample to measure speed
2. **Metric**: `performance = round(1000000 / milliseconds)`
3. **Distribution**: Samples allocated proportionally to performance
4. **Parallelization**: All slaves work simultaneously
5. **Base64 Transfer**: Images sent as base64 over WebSocket
6. **Immediate Cleanup**: Slaves delete render files immediately after sending
7. **Timeout Detection**: 30s timeout per job with automatic retry
8. **Progress Tracking**: Real-time progress with ETA calculation
9. **Resume Capability**: Saves progress to cache.json, can resume interrupted renders

### Error Handling

- **Single Frame**: Redistribute work to remaining slaves
- **Animation**: Stop entire render on slave disconnect
- **Render Failures**: Send ERROR message, track error count
- **Connection Loss**: Log disconnect, cleanup resources
- **Crash Recovery**: After 3 errors or 3 timeouts, cleanup cache and reset state
- **Job Timeouts**: 30s per job, automatic retry with tracking
- **Graceful Shutdown**: SIGINT/SIGTERM handled, FINISH sent to all slaves

---

## Module Dependencies

```
index.js
  ├── blender-downloader.js
  │   ├── blender-resolver.js
  │   └── process-wrapper.js
  ├── master.js
  │   └── master-core.js
  │       ├── master-messages.js
  │       ├── master-singleframe.js
  │       │   ├── image-compositor.js
  │       │   └── progress-tracker.js
  │       └── master-animation.js
  │           ├── video-encoder.js
  │           └── progress-tracker.js
  └── slave.js
      └── slave-handlers.js
          └── blender-executor.js

Shared Utilities:
  ├── utils.js
  │   └── blender-resolver.js
  ├── process-wrapper.js
  ├── blender-executor.js
  │   ├── blender-resolver.js
  │   └── process-wrapper.js
  ├── image-compositor.js (uses sharp)
  ├── video-encoder.js (uses fluent-ffmpeg)
  ├── progress-tracker.js
  └── quality-presets.js
```

---

## Design Principles

1. **Single Responsibility**: Each file has one clear purpose
2. **Dependency Injection**: Functions receive context as parameters
3. **Modularity**: Easy to test, extend, and maintain
4. **No Circular Dependencies**: Clean import hierarchy
5. **Manageable File Size**: All files under 400 lines
6. **No Shared Filesystem**: All file transfers via WebSocket (base64)
7. **Automatic Cleanup**: Resources cleaned immediately after use
8. **Graceful Degradation**: Handles failures with recovery mechanisms

---

## Extension Points

### Adding New Render Modes
Create new file like `master-custommode.js`, import in `master-core.js`, call from `startRendering()`

### Custom Message Types
1. Add to `MessageType` enum in `utils.js`
2. Add handler in `master-messages.js` or `slave-handlers.js`
3. Implement business logic

### Additional Blender Features
Extend `blender-executor.js` with new command builders or metadata extractors

### Alternative Compositing
Replace `image-compositor.js` with different averaging algorithm or library

### Additional Blender Versions
Add custom version handling in `blender-downloader.js` or use existing download mechanisms

### Custom Progress Tracking
Extend `progress-tracker.js` with additional metrics or storage backends

---

## Performance Characteristics

- **Startup**: ~1-2s (metadata extraction from .blend file)
- **File Transfer**: Depends on .blend size and network (base64 encoded)
- **Benchmark**: ~1-10s per slave (depends on scene complexity)
- **Overhead**: Minimal WebSocket + base64 encoding (~33% size increase)
- **Scalability**: Linear with slave count
- **Memory**: Proportional to image size × slave count (in-memory compositing)
- **Cleanup**: Immediate after each operation (minimal disk usage)
- **Blender Download**: First-time only, ~200-500MB depending on platform

---

## Technology Stack

- **Runtime**: Bun (JavaScript/TypeScript runtime)
- **CLI**: commander (argument parsing)
- **WebSocket**: ws (bidirectional communication)
- **Image Processing**: sharp (fast, native image manipulation)
- **Video Encoding**: fluent-ffmpeg (FFmpeg wrapper)
- **Renderer**: Blender (headless mode via CLI, auto-downloadable)
- **Process Management**: child_process with bash wrapper
- **Environment Config**: dotenv (environment variable management)
- **File Transfer**: Base64 encoding over WebSocket (no shared filesystem)

## Key Features Summary

1. **No Shared Filesystem**: .blend files transferred via WebSocket (base64)
2. **Automatic Blender Installation**: Download and manage Blender versions
3. **Performance-Based Distribution**: Benchmarking for optimal sample allocation
4. **Automatic Cleanup**: Immediate deletion of cache files after use
5. **Progress Tracking**: Real-time progress with ETA and resume capability
6. **Crash Recovery**: Automatic recovery after 3 errors/timeouts
7. **Video Encoding**: H.264 HDR with configurable quality and presets
8. **Output Protection**: Automatic backup before overwriting
9. **Graceful Shutdown**: Clean resource cleanup on SIGINT/SIGTERM

