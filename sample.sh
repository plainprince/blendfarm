#! /bin/bash

blenderPath=/Applications/Blender.app/Contents/MacOS/Blender
datarender=$(date +"%Y%m%d_%H-%M")
datascript=$(date +"%Y%m%d_%H-%M")
__dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

msg()
{
	msg=$1
	datamsg=$(date +"%Y%m%d_%H-%M")
	#telegram-send "$datarender - $datamsg - render $1"
	echo "$datascript -- $datarender - $datamsg - render $1"
}
function startrender()
{
	imagename=$1
	curframe=$2
	resolutionPercent=$3
	renderEngine=$4
	renderQuality=$5
	scene=$6
	renderoverwrite=$7
	renderplaceholder=$8
	pythonfile=$9
	strscene=""
	if [ ! -z "$scene" -a "$scene"!="" ]; then
		strscene="-S \"$scene\""
	fi
	strimage=""
	if [ ! -z "$imagename" -a "$imagename"!="" ]; then
		strimage="-o \"$imagename\""
	fi
	strpython=""
	if [ ! -z "$pythonfile" -a "$pythonfile"!="" ]; then
		strpython="-P \"$pythonfile\""
	fi
	pythonexpr="import bpy; scn = bpy.context.scene; rnd = scn.render; "
	if (( $resolutionPercent > 0 )); then
		pythonexpr="${pythonexpr}rnd.resolution_percentage="$resolutionPercent"; "
	fi
	if [ ! -z "$renderEngine" -a "$renderEngine"!="" ]; then
		pythonexpr="${pythonexpr}scn.render.engine='"$renderEngine"'; "
	fi
	if (( $renderQuality > 0 )); then
		pythonexpr="${pythonexpr}scn.cycles.samples="$renderQuality"; "
		pythonexpr="${pythonexpr}scn.eevee.taa_render_samples="$renderQuality"; "
	fi
	if [ ! -z "$renderoverwrite" -a "$renderoverwrite"!="" ]; then
		pythonexpr="${pythonexpr}scn.render.use_overwrite=$renderoverwrite; "
	fi
	if [ ! -z "$renderplaceholder" -a "$renderplaceholder"!="" ]; then
		pythonexpr="${pythonexpr}scn.render.use_placeholder=$renderplaceholder; "
	fi
	comm="$blenderPath -b \"$file\" -x 1 $strscene $strimage --python-expr \"$pythonexpr\" $strpython -f $curframe"
	echo "**** before launching Blender" "$file" "$imagename"
	$blenderPath -b "$file" -x 1 $strscene $strimage --python-expr "$pythonexpr" $strpython -f $curframe 
	echo "**** after close Blender" "$file" "$imagename"
	msg "$curframe"
}

################################

mainPath="/Volumes/Extreme Pro/blender/"
file=$mainPath"crystal.blend"

fileout=""
resperc=0
# 0: value from .blend file
rendeng=""
## BLENDER_EEVEE_NEXT - BLENDER_WORKBENCH - CYCLES
rendqual=1
#max samples for Cycles and samples for Eevee
scene=""
#empty: value from .blend file
overwrite=""
#empty: value from .blend file
placeholder=""
#empty: value from .blend file
pythonfile=""
#.py file

millsecStart=$(date +%s%3N) 
echo "**** Start renders"
datarender=$(date +"%Y%m%d_%H-%M") 
startrender "$fileout" "27" "$resperc" "$rendeng" "$rendqual" "$scene" "$overwrite" "$placeholder" "$pythonfile" 
echo "**** End renders"
millsecEnd=$(date +%s%3N) 
duration=$((millsecEnd-millsecStart)) 
durationn=$(expr $millsecEnd - $millsecStart) 
echo "**** render milliseconds = $duration ($durationn)" 

msg "end"
echo "done"

