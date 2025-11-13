@echo off

SETLOCAL
set mainPath=/Volumes/Extreme Pro/blender/
set file=%mainPath%crystal.blend
set blenderPath=/Applications/Blender.app/Contents/MacOS/Blender

set fileout=Someoutputpath
set resperc=0
REM 0: value from .blend file
set rendeng=
REM BLENDER_EEVEE_NEXT - BLENDER_WORKBENCH - CYCLES
set rendqual=1
REM max samples for Cycles and samples for Eevee
set scene=
REM empty: value from .blend file
set overwrite=
REM empty: value from .blend file
set placeholder=
REM empty: value from .blend file
set pythonfile=# Some python code
REM .py file

echo "**** Start renders"
set datarender=%TIME% 
CALL :startrender "%fileout%", "1", "%resperc%", "%rendeng%", "%rendqual%", "%scene%", "%overwrite%", "%placeholder%", "%pythonfile%" 
echo "**** End renders"

CALL :msg "end"
echo "done"

EXIT /B %ERRORLEVEL% 

:msg
SETLOCAL
set msg=%~1
set datamsg=%TIME%
::telegram-send "%datarender% - %datamsg% - render %msg%"
echo "%datascript% -- %datarender% - %datamsg% - render %msg%"
ENDLOCAL
EXIT /B 0

:startrender
SETLOCAL
set imageName=%~1
set curframe=%~2
set resolutionPercent=%~3
set renderEngine=%~4
set renderQuality=%~5
set scene=%~6
set renderoverwrite=%~7
set renderplaceholder=%~8
set pythonfile=%~9
set strscene=
IF NOT [%scene%]==[] set strscene=-S %scene%
set strimage=
IF NOT [%imageName%]==[] set strimage=-o %imagename%
set strpython=
IF NOT [%pythonfile%]==[] set strpython=-P %pythonfile%
set pythonexpr=import bpy; scn = bpy.context.scene; rnd = scn.render; 
IF %resolutionPercent% GTR 0 set pythonexpr=%pythonexpr% rnd.resolution_percentage=%resolutionPercent%;  
IF NOT [%renderEngine%]==[] set pythonexpr=%pythonexpr% scn.render.engine='%renderEngine%'; 
IF %renderQuality% GTR 0 set pythonexpr=%pythonexpr% scn.cycles.samples=%$renderQuality%; scn.eevee.taa_render_samples=%renderQuality%; 
IF NOT [%renderoverwrite%]==[] set pythonexpr=%pythonexpr% scn.render.use_overwrite=%renderoverwrite%; 
IF NOT [%renderplaceholder%]==[] set pythonexpr=%pythonexpr% scn.render.use_placeholder=%renderplaceholder%; 
echo "**** before launching Blender" "%file%" "%imagename%"
CALL "%blenderPath%" -b "%file%" -x 1 %strscene% %strimage% --python-expr "%pythonexpr%" %strpython% -f %curframe%
echo "**** after close Blender" "%file%" "%imagename%"
CALL :msg "%curframe%"
ENDLOCAL
EXIT /B 0

