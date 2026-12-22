function Get-AndroidQaApk {
 param([string]$Cache)
 $version='1.15.1'
 $digest='577cd2e1289c00a6c11b230b7bc562029a116382cb2b9dea2a24b5bb7495836e'
 $file="Obsidian-$version.apk"
 $path=Join-Path $Cache $file
 if(!(Test-Path -LiteralPath $path)){
  $temp="$path.$([guid]::NewGuid().ToString('n')).part"
  try {
   Invoke-WebRequest -Uri "https://github.com/obsidianmd/obsidian-releases/releases/download/v$version/$file" -OutFile $temp -TimeoutSec 180
   if((Get-FileHash -LiteralPath $temp).Hash -ne $digest){throw 'Unexpected Obsidian APK digest'}
   Move-Item -LiteralPath $temp -Destination $path
  } finally {if(Test-Path -LiteralPath $temp){Remove-Item -LiteralPath $temp}}
 }
 if((Get-FileHash -LiteralPath $path).Hash -ne $digest){throw "Unexpected Obsidian APK digest: $path"}
 return $path
}

function Start-AndroidQaEmulator {
 param($Session)
 $name=$Session.name
 $port=$Session.port
 $serial="emulator-$port"
 $out=$Session.output
 if($name -cnotmatch '^wbqa_[a-f0-9]{12}$' -or $port -lt 5554 -or $port -gt 5682 -or $port%2){throw 'Invalid QA emulator name or port'}
 if((adb devices) -match "^$serial\s"){throw "Already running: $serial"}
 if(Test-Path -LiteralPath "$env:ANDROID_AVD_HOME/$name.ini"){throw 'QA AVD must be new'}
 'no' | avdmanager create avd -n $name -k 'system-images;android-36;google_apis;x86_64' -d pixel_6 *> "$out/create.log"
 if($LASTEXITCODE){throw "Cannot create AVD, see $out/create.log"}
 $Session.created=$true
 $hardware=Join-Path $env:ANDROID_AVD_HOME "$name.avd/config.ini"
 $settings=(Get-Content -LiteralPath $hardware) -replace '^hw.lcd.width\s*=.*','hw.lcd.width = 720' -replace '^hw.lcd.height\s*=.*','hw.lcd.height = 1600' -replace '^hw.lcd.density\s*=.*','hw.lcd.density = 280'
 $settings | Set-Content -LiteralPath $hardware -Encoding utf8NoBOM
 $flags="-avd $name -port $port -no-window -no-snapshot -no-boot-anim -no-audio -gpu swiftshader -cores 4 -memory 4096 -no-metrics -feature -Vulkan"
 $Session.process=Start-Process -WindowStyle Hidden -FilePath (Get-Command emulator.exe).Source -ArgumentList $flags -RedirectStandardOutput "$out/emulator.log" -RedirectStandardError "$out/emulator-error.log" -PassThru
 $deadline=(Get-Date).AddSeconds($Session.timeout)
 while((Get-Date) -lt $deadline){
  if($Session.process.HasExited){throw 'Emulator exited during boot'}
  if((adb devices) -match "^$serial\s+device\b"){
   if((adb -s $serial shell getprop ro.boot.qemu.avd_name) -cne $name){throw 'Wrong emulator'}
   if((adb -s $serial shell getprop sys.boot_completed) -eq '1'){return}
  }
  Start-Sleep -Seconds 2
 }
 throw "Android boot timeout: $serial"
}

function Stop-AndroidQaEmulator {
 param($Session)
 if(!$Session.created){return}
 $name=$Session.name
 $serial="emulator-$($Session.port)"
 if($Session.process -and !$Session.process.HasExited){
  $actual=adb -s $serial emu avd name 2>$null | Select-Object -First 1
  if(!$actual -or $actual.Trim() -cne $name){throw 'Cannot identify QA emulator during cleanup'}
  adb -s $serial emu kill | Out-Null
  if(!$Session.process.WaitForExit(30000)){throw 'Emulator shutdown timeout'}
 }
 if($name -cnotmatch '^wbqa_[a-f0-9]{12}$' -or $env:ANDROID_AVD_HOME -ne "$($Session.output)/avd"){throw 'Unexpected AVD directory'}
 avdmanager delete avd -n $name *> "$($Session.output)/delete.log"
 if($LASTEXITCODE -or (Test-Path -LiteralPath "$env:ANDROID_AVD_HOME/$name.avd")){throw 'Cannot remove QA AVD'}
}
