# Quick Start Guide

## Architecture Note

**Important**: Slaves are servers that masters connect to. Start slaves first, then start the master. This allows slaves to work with different masters over time without needing to know the master's address in advance.

---

## Single Frame Rendering (with 3 slaves)

### Terminal 1-3 - Start Slaves First

**First Time (Downloads Blender Automatically)**:
```bash
# Terminal 1
bun run index.js --slave --port 3001 --download-blender

# Terminal 2
bun run index.js --slave --port 3002 --download-blender

# Terminal 3
bun run index.js --slave --port 3003 --download-blender
```

**Subsequent Runs**:
```bash
# Terminal 1
bun run index.js --slave --port 3001

# Terminal 2
bun run index.js --slave --port 3002

# Terminal 3
bun run index.js --slave --port 3003
```

### Terminal 4 - Start Master (Connects to Slaves)
```bash
bun run index.js --master \
  --blend /Volumes/Extreme\ Pro/blender/crystal.blend \
  --frame 27 \
  --slaves localhost:3001,localhost:3002,localhost:3003
```

**Output**: `render/main.png`

---

## Animation Rendering

### Start Slaves (same as above)
Terminals 1-3: Start slave servers on ports 3001, 3002, 3003

### Terminal 4 - Master (without --frame)
```bash
bun run index.js --master \
  --blend /Volumes/Extreme\ Pro/blender/crystal.blend \
  --slaves localhost:3001,localhost:3002,localhost:3003
```

**Output**: `render/0001.png`, `render/0002.png`, etc.

---

## Multi-Computer Setup

### Computer 2 & 3 (Slaves - Start First)

**Computer 2** (192.168.1.101) - First Time:
```bash
bun run index.js --slave --port 3001 --download-blender
```

**Computer 3** (192.168.1.102) - First Time:
```bash
bun run index.js --slave --port 3001 --download-blender
```

**Subsequent Runs**:
```bash
# Computer 2
bun run index.js --slave --port 3001

# Computer 3
bun run index.js --slave --port 3001
```

### Computer 1 (Master - Start After Slaves)

**Computer 1** (192.168.1.100):
```bash
bun run index.js --master \
  --blend /path/to/project.blend \
  --frame 1 \
  --slaves 192.168.1.101:3001,192.168.1.102:3001
```

**Note**: The master automatically transfers the .blend file to all slaves via WebSocket (base64 encoded). Each slave stores it temporarily in their cache directory and cleans it up when the master finishes or disconnects. No shared filesystem required!

---

## Reusing Slaves

One of the key benefits of this architecture:

1. Start your slaves once:
```bash
bun run index.js --slave --port 3001
bun run index.js --slave --port 3002
```

2. Run multiple masters sequentially (different projects):
```bash
# First render
bun run index.js --master --blend project1.blend --frame 1 --slaves localhost:3001,localhost:3002

# After it completes, run another
bun run index.js --master --blend project2.blend --frame 5 --slaves localhost:3001,localhost:3002

# And another
bun run index.js --master --blend animation.blend --slaves localhost:3001,localhost:3002
```

Slaves stay running and can serve multiple masters!

---

## Environment Variables

Set custom Blender path (optional, auto-download is recommended):
```bash
export BLENDER_PATH=/path/to/blender
```

Or use the auto-download feature:
```bash
# Downloads latest version
bun run index.js --slave --port 3001 --download-blender

# Downloads specific version
bun run index.js --slave --port 3001 --download-blender 4.5.4
```

---

## Troubleshooting

### Blender not found
**Solution 1** (Recommended): Use auto-download
```bash
bun run index.js --slave --port 3001 --download-blender
```

**Solution 2**: Set environment variable
```bash
export BLENDER_PATH=/Applications/Blender.app/Contents/MacOS/Blender
```

**Solution 3**: Install to default system location

### Port already in use
Change the `--port` argument for slaves to a different number

### Master can't connect to slaves
- Verify slaves are running first
- Check firewall settings
- Ensure correct slave addresses and ports
- Try pinging the slave host

### Blend file not found
- Use absolute paths on the master machine
- File does NOT need to exist on slave machines (transferred automatically)
- Check file permissions on master

### Slow file transfer
- .blend files are transferred via WebSocket (base64 encoded)
- Large files (>500MB) may take time on slow networks
- Consider compressing textures or using packed .blend files

---

## How It Works

### Single Frame Mode
1. **Slaves start**: Each slave becomes a WebSocket server
2. **Master starts**: Extracts metadata from .blend file
3. **Master connects**: Master connects to each slave server
4. **Slaves ready**: Slaves send SLAVE_READY message
5. **Sync**: Master sends .blend file (base64 encoded) to all slaves
6. **Slaves save**: Slaves save .blend to cache, send SYNC_COMPLETE
7. **Benchmark Phase**: Each slave renders 1 sample, master measures time
8. **Performance Calculation**: `performance = round(1000000 / milliseconds)`
9. **Sample Distribution**: Remaining samples distributed proportionally
10. **Render Phase**: Each slave renders its allocated samples in parallel
11. **Immediate Cleanup**: Slaves delete rendered files after sending to master
12. **Compositing**: Master averages all images pixel-by-pixel
13. **Output**: Final image saved as `render/main.png`
14. **Finish**: Master sends FINISH, slaves cleanup cached .blend files
15. **Reusable**: Slaves remain running, ready for next master

### Animation Mode
1. **Slaves start**: Each slave becomes a WebSocket server
2. **Master starts**: Extracts metadata (frame range) from .blend file
3. **Master connects**: Master connects to each slave server
4. **Slaves ready**: Slaves send SLAVE_READY message
5. **Sync**: Master sends .blend file (base64 encoded) to all slaves
6. **Slaves save**: Slaves save .blend to cache, send SYNC_COMPLETE
7. **Round-Robin Distribution**: Frames assigned to next available slave
8. **Parallel Rendering**: Multiple frames render simultaneously
9. **Immediate Cleanup**: Slaves delete rendered files after sending to master
10. **Frame Saving**: Master saves each frame as `render/####.png`
11. **Optional Video**: Master encodes frames to H.264 HDR video
12. **Finish**: Master sends FINISH, slaves cleanup cached .blend files
13. **Reusable**: Slaves remain running, ready for next master

---

## Command Reference

### Slave
```bash
bun run index.js --slave --port <port> [--download-blender [version]]
```

**Options:**
- `--port <number>` - Port number for slave server (default: 3000)
- `--download-blender [version]` - Download Blender (default: latest, or specify version like 4.5.4)
- `--dotenv-path <path>` - Load environment variables from .env file

### Master
```bash
bun run index.js --master --blend <path> --slaves <list> [--frame <num>] [--encode-video] [--output <path>] [--resume]
```

**Options:**
- `--blend <path>` - Path to .blend file (required)
- `--slaves <list>` - Comma-separated slave addresses (required, e.g., "localhost:3001,192.168.1.100:3001")
- `--frame <number>` - Specific frame (omit for animation)
- `--encode-video` - Encode animation to video (animation mode only)
- `--output <path>` - Video output path (default: render/animation.mp4)
- `--video-crf <number>` - Video quality, lower = better (default: 17)
- `--video-preset <name>` - Encoding preset (default: medium)
- `--overwrite` - Overwrite existing output without backup
- `--resume` - Resume from previous render progress
- `--dotenv-path <path>` - Load environment variables from .env file

---

## Example from sample.sh

The original `sample.sh` script was a single-machine solution:
```bash
startrender "$fileout" "27" "$resperc" "$rendeng" "$rendqual" "$scene" "$overwrite" "$placeholder" "$pythonfile"
```

With blendfarm, you get:
- ✓ Distributed rendering across multiple machines
- ✓ Performance-based sample allocation
- ✓ Automatic benchmarking
- ✓ Image compositing
- ✓ WebSocket communication with base64 file transfer
- ✓ No shared filesystem required
- ✓ Automatic Blender installation
- ✓ Reusable slave servers
- ✓ Work with different masters
- ✓ Progress tracking and resume capability
- ✓ Crash recovery
- ✓ Video encoding with H.264 HDR

All with simple commands!
