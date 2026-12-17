<#
.SYNOPSIS
使用本机已有 GCC 检查 A/B/C 固件逻辑和 MQTT 契约。
.DESCRIPTION
不安装工具、不连接网络、不使用真实配置。构建输出写入 firmware/artifacts/。
主机替身测试不能替代固定 SDK 交叉编译、烧录和真实板间消息验收。
#>
param([string]$Compiler = 'gcc', [string]$CjsonDirectory = '')

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))
$application = Join-Path $projectRoot 'firmware/applications/SproutSync'
$privateConfig = Join-Path $application 'config/sproutsync_private_config.h'
if (Test-Path -LiteralPath $privateConfig) {
    throw '生产源码旁存在真实私有配置。主机测试必须使用测试替身，请在无真实私有配置的检出目录运行。'
}
$compilerCommand = Get-Command $Compiler -ErrorAction Stop
$outputDirectory = Join-Path $projectRoot "firmware/artifacts/host-tests-$([guid]::NewGuid().ToString('N'))"
New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null
$previousPath = $env:PATH
$previousTemp = $env:TEMP
$previousTmp = $env:TMP
$previousConsoleEncoding = [Console]::OutputEncoding

function Invoke-ParserPlan([string]$Program, [string]$PlanPath, [string]$ResultsPath) {
    # Node lays out the fixtures and validates the results. PowerShell runs the native probes.
    $plan = ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($PlanPath))
    $results = foreach ($entry in $plan) {
        $caseArguments = [string[]]$entry
        $stdout = & $Program @caseArguments
        [pscustomobject]@{ status = $LASTEXITCODE; stdout = ($stdout -join [Environment]::NewLine); stderr = '' }
    }
    [IO.File]::WriteAllText($ResultsPath, (ConvertTo-Json -InputObject @($results) -Depth 4))
}

function Invoke-FirmwareCapture([string]$Program, [string]$CapturePath, [string[]]$ProgramArguments = @()) {
    $stdout = & $Program @ProgramArguments
    if ($LASTEXITCODE -ne 0) { throw "$Program 执行失败（exit $LASTEXITCODE）。" }
    [IO.File]::WriteAllLines($CapturePath, [string[]]@($stdout))
}

function Invoke-EncoderContract([string]$Program, [string]$Script) {
    $capturePath = Join-Path $outputDirectory ((Split-Path -Leaf $Program) + '.jsonl')
    Invoke-FirmwareCapture $Program $capturePath @('--emit')
    & node (Join-Path $PSScriptRoot $Script) --capture $capturePath
    if ($LASTEXITCODE -ne 0) { throw "$Script 与 Ajv 契约对照失败。" }
}

try {
    # 只影响本次测试，帮助编译器子进程找到 DLL；退出时恢复原环境。
    $env:PATH = (Split-Path -Parent $compilerCommand.Source) + [IO.Path]::PathSeparator + $env:PATH
    $env:TEMP = $outputDirectory
    $env:TMP = $outputDirectory
    [Console]::OutputEncoding = [Text.Encoding]::UTF8
    $common = @(
        '-std=c99', '-Wall', '-Wextra', '-Werror', '-ffunction-sections', '-fdata-sections',
        "-I$(Join-Path $PSScriptRoot 'include')",
        "-I$(Join-Path $application 'common/protocol')",
        "-I$(Join-Path $application 'common/mqtt')",
        "-I$(Join-Path $application 'common/wifi')",
        "-I$(Join-Path $application 'common/identity')",
        "-I$(Join-Path $application 'common/runtime')",
        "-I$(Join-Path $application 'boards/e53_sc1')",
        "-I$(Join-Path $application 'boards/e53_sc2')",
        "-I$(Join-Path $application 'boards/e53_ia1')",
        "-I$(Join-Path $application 'boards/soil_adc')",
        "-I$(Join-Path $application 'nodes/A')",
        "-I$(Join-Path $application 'nodes/B')",
        "-I$(Join-Path $application 'nodes/C')",
        "-I$(Join-Path $application 'config')"
    )
    foreach ($profile in @('A', 'B')) {
        $define = "-DSPROUTSYNC_NODE_PROFILE_$profile"
        $executable = Join-Path $outputDirectory "mqtt-$profile.exe"
        & $compilerCommand.Source @common $define (Join-Path $PSScriptRoot 'test_mqtt.c') '-Wl,--gc-sections' '-o' $executable
        if ($LASTEXITCODE -ne 0) { throw "$profile 角色主机测试编译失败。" }
        & $executable
        if ($LASTEXITCODE -ne 0) { throw "$profile 角色主机测试执行失败。" }
        & $compilerCommand.Source @common $define '-fsyntax-only' (Join-Path $application 'common/runtime/sproutsync_main.c')
        if ($LASTEXITCODE -ne 0) { throw "$profile 角色应用入口语法检查失败。" }
        $bootExecutable = Join-Path $outputDirectory "boot-$profile.exe"
        & $compilerCommand.Source @common $define (Join-Path $PSScriptRoot 'test_boot.c') '-Wl,--gc-sections' '-o' $bootExecutable
        if ($LASTEXITCODE -ne 0) { throw "$profile 角色 bootId 主机测试编译失败。" }
        & $bootExecutable
        if ($LASTEXITCODE -ne 0) { throw "$profile 角色 bootId 主机测试执行失败。" }
    }

    $timingExecutable = Join-Path $outputDirectory 'timing.exe'
    & $compilerCommand.Source @common '-DSPROUTSYNC_NODE_PROFILE_B' (Join-Path $PSScriptRoot 'test_timing.c') '-Wl,--gc-sections' '-o' $timingExecutable
    if ($LASTEXITCODE -ne 0) { throw '采样时序主机测试编译失败。' }
    & $timingExecutable
    if ($LASTEXITCODE -ne 0) { throw '采样时序主机测试执行失败。' }

    $coverExecutable = Join-Path $outputDirectory 'cover-state.exe'
    & $compilerCommand.Source @common (Join-Path $PSScriptRoot 'test_cover_state.c') '-lm' '-o' $coverExecutable
    if ($LASTEXITCODE -ne 0) { throw 'C 盖子状态机主机测试编译失败。' }
    & $coverExecutable
    if ($LASTEXITCODE -ne 0) { throw 'C 盖子状态机主机测试执行失败。' }

    $potTiltExecutable = Join-Path $outputDirectory 'pot-tilt.exe'
    & $compilerCommand.Source @common (Join-Path $PSScriptRoot 'test_pot_tilt.c') (Join-Path $application 'nodes/C/sproutsync_pot_tilt.c') '-lm' '-o' $potTiltExecutable
    if ($LASTEXITCODE -ne 0) { throw 'C 倾倒状态机主机测试编译失败。' }
    & $potTiltExecutable
    if ($LASTEXITCODE -ne 0) { throw 'C 倾倒状态机主机测试执行失败。' }

    # C 角色现在允许通过公共运行入口进行语法检查；硬件驱动和编码另有主机测试。
    $cDiagnostics = & $compilerCommand.Source @common '-DSPROUTSYNC_NODE_PROFILE_C' '-fsyntax-only' (Join-Path $application 'common/runtime/sproutsync_main.c') 2>&1
    if ($LASTEXITCODE -ne 0) { throw "C 角色应用入口语法检查失败：$cDiagnostics" }
    Write-Output 'PASS: C 角色公共运行入口语法检查。'

    # 同时禁止没有角色或多个角色的配置。
    $invalidProfiles = @(
        @('-DSPROUTSYNC_NODE_PROFILE_A', '-DSPROUTSYNC_NODE_PROFILE_B'),
        @()
    )
    foreach ($profileArguments in $invalidProfiles) {
        # Windows PowerShell 5.1 turns redirected native stderr into ErrorRecords.
        # Capture the deliberate build failure before restoring the suite's error policy.
        $previousErrorAction = $ErrorActionPreference
        try {
            $ErrorActionPreference = 'Continue'
            $diagnostics = & $compilerCommand.Source @common @profileArguments '-fsyntax-only' (Join-Path $application 'common/runtime/sproutsync_main.c') 2>&1
        } finally {
            $ErrorActionPreference = $previousErrorAction
        }
        if ($LASTEXITCODE -eq 0) { throw "无效角色配置意外通过：$profileArguments" }
        if (($diagnostics -join "`n") -notmatch '#error') { throw "无效角色失败原因与预期不同：$diagnostics" }
    }
    Write-Output 'PASS: 多角色 / 缺少角色 均被编译期约束阻止。'
    foreach ($case in @('test_input_state', 'test_input_queue', 'test_b_sessions')) {
        $executable = Join-Path $outputDirectory "$case.exe"
        & $compilerCommand.Source @common (Join-Path $PSScriptRoot "$case.c") (Join-Path $application 'nodes/B/sproutsync_input_state.c') '-o' $executable
        if ($LASTEXITCODE -ne 0) { throw "$case 编译失败。" }
        & $executable
        if ($LASTEXITCODE -ne 0) { throw "$case 执行失败。" }
    }
    if ($CjsonDirectory) {
        # 使用与固定 SDK 相同的真实 cJSON，不用“总是返回成功”的解析替身。
        foreach ($name in @('cJSON.c', 'cJSON.h')) {
            if (-not (Test-Path -LiteralPath (Join-Path $CjsonDirectory $name))) { throw "缺少 $name" }
        }
        $executable = Join-Path $outputDirectory 'input-protocol.exe'
        & $compilerCommand.Source "-I$CjsonDirectory" @common (Join-Path $PSScriptRoot 'test_input_protocol.c') (Join-Path $application 'nodes/B/sproutsync_input_protocol.c') (Join-Path $CjsonDirectory 'cJSON.c') '-o' $executable
        if ($LASTEXITCODE -ne 0) { throw '真实 cJSON 接收解析器编译失败。' }
        $inputPlan = Join-Path $outputDirectory 'input-plan.json'
        $inputResults = Join-Path $outputDirectory 'input-results.json'
        & node (Join-Path $PSScriptRoot 'input-protocol-cases.mjs') --output-directory $outputDirectory --prepare $inputPlan
        if ($LASTEXITCODE -ne 0) { throw '输入解析器样例准备失败。' }
        Invoke-ParserPlan $executable $inputPlan $inputResults
        & node (Join-Path $PSScriptRoot 'input-protocol-cases.mjs') --output-directory $outputDirectory --results $inputResults
        if ($LASTEXITCODE -ne 0) { throw 'C99 与 Ajv 接收样例对照失败。' }
        & $compilerCommand.Source "-I$CjsonDirectory" @common '-DSPROUTSYNC_NODE_PROFILE_B' '-fsyntax-only' (Join-Path $application 'nodes/B/sproutsync_inputs.c')
        if ($LASTEXITCODE -ne 0) { throw '接收工作任务语法检查失败。' }

        $aExecutable = Join-Path $outputDirectory 'node-a.exe'
        & $compilerCommand.Source "-I$CjsonDirectory" @common '-DSPROUTSYNC_NODE_PROFILE_A' (Join-Path $PSScriptRoot 'test_a_node.c') (Join-Path $CjsonDirectory 'cJSON.c') '-lm' '-o' $aExecutable
        if ($LASTEXITCODE -ne 0) { throw 'A 节点主机编码测试编译失败。' }
        & $aExecutable
        if ($LASTEXITCODE -ne 0) { throw 'A 节点主机编码测试执行失败。' }
        Invoke-EncoderContract $aExecutable 'a-node-contract.mjs'

        $cExecutable = Join-Path $outputDirectory 'node-c.exe'
        & $compilerCommand.Source "-I$CjsonDirectory" @common '-DSPROUTSYNC_NODE_PROFILE_C' (Join-Path $PSScriptRoot 'test_c_node.c') (Join-Path $application 'nodes/C/sproutsync_cover_state.c') (Join-Path $CjsonDirectory 'cJSON.c') '-o' $cExecutable
        if ($LASTEXITCODE -ne 0) { throw 'C 节点主机编码测试编译失败。' }
        & $cExecutable
        if ($LASTEXITCODE -ne 0) { throw 'C 节点主机编码测试执行失败。' }
        Invoke-EncoderContract $cExecutable 'c-node-contract.mjs'
        $cEventExecutable = Join-Path $outputDirectory 'node-c-event.exe'
        $coverDefines = @(
            '-DSPROUTSYNC_NODE_PROFILE_C',
            '-DSPROUTSYNC_COVER_STATE_ENABLED=1',
            '-DSPROUTSYNC_COVER_CLOSED_MIN_DEG=-5.0f',
            '-DSPROUTSYNC_COVER_CLOSED_MAX_DEG=5.0f',
            '-DSPROUTSYNC_COVER_OPEN_MIN_DEG=70.0f',
            '-DSPROUTSYNC_COVER_OPEN_MAX_DEG=110.0f',
            '-DSPROUTSYNC_COVER_STABLE_SAMPLES=3'
        )
        & $compilerCommand.Source "-I$CjsonDirectory" @common @coverDefines (Join-Path $PSScriptRoot 'test_c_event_node.c') (Join-Path $application 'nodes/C/sproutsync_cover_state.c') (Join-Path $CjsonDirectory 'cJSON.c') '-o' $cEventExecutable
        if ($LASTEXITCODE -ne 0) { throw 'C 状态事件主机测试编译失败。' }
        & $cEventExecutable
        if ($LASTEXITCODE -ne 0) { throw 'C 状态事件主机测试执行失败。' }
        Invoke-EncoderContract $cEventExecutable 'c-event-node-contract.mjs'

        $potEventExecutable = Join-Path $outputDirectory 'node-c-pot-event.exe'
        & $compilerCommand.Source "-I$CjsonDirectory" @common '-DSPROUTSYNC_NODE_PROFILE_C' '-DSPROUTSYNC_POT_TILT_ENABLED=1' (Join-Path $PSScriptRoot 'test_c_pot_event.c') (Join-Path $application 'nodes/C/sproutsync_cover_state.c') (Join-Path $CjsonDirectory 'cJSON.c') '-lm' '-o' $potEventExecutable
        if ($LASTEXITCODE -ne 0) { throw 'C 倾倒事件主机测试编译失败。' }
        & $potEventExecutable
        if ($LASTEXITCODE -ne 0) { throw 'C 倾倒事件主机测试执行失败。' }
        Invoke-EncoderContract $potEventExecutable 'c-pot-event-contract.mjs'

        $sdkDirectory = Split-Path -Parent (Split-Path -Parent $CjsonDirectory)
        $hardwareHeaders = Join-Path $sdkDirectory 'base/iot_hardware/interfaces/kits/wifiiot_lite'
        $bExecutables = @()
        $bSources = @(
            (Join-Path $application 'nodes/B/sproutsync_control.c'),
            (Join-Path $application 'nodes/B/sproutsync_command_protocol.c'),
            (Join-Path $application 'nodes/B/sproutsync_input_protocol.c'),
            (Join-Path $CjsonDirectory 'cJSON.c')
        )
        foreach ($closedCover in @(0, 1)) {
            $executable = Join-Path $outputDirectory "b-control-$closedCover.exe"
            & $compilerCommand.Source "-I$CjsonDirectory" @common '-DSPROUTSYNC_NODE_PROFILE_B' "-DSPROUTSYNC_REQUIRE_CLOSED_COVER=$closedCover" (Join-Path $PSScriptRoot 'test_b_control.c') @bSources '-lm' '-o' $executable
            if ($LASTEXITCODE -ne 0) { throw "B 控制器主机测试编译失败（requireClosedCover=$closedCover）。" }
            $bExecutables += $executable
        }
        $bRuntime = Join-Path $outputDirectory 'b-runtime.exe'
        & $compilerCommand.Source "-I$CjsonDirectory" @common '-DSPROUTSYNC_NODE_PROFILE_B' (Join-Path $PSScriptRoot 'test_b_runtime.c') (Join-Path $application 'nodes/B/sproutsync_input_state.c') @bSources '-lm' '-o' $bRuntime
        if ($LASTEXITCODE -ne 0) { throw 'B 运行钩子主机测试编译失败。' }
        $bPlan = Join-Path $outputDirectory 'b-plan.json'
        $bResults = Join-Path $outputDirectory 'b-results.json'
        $bContract = Join-Path $PSScriptRoot 'b-command-contract.mjs'
        & node $bContract --prepare $outputDirectory $bPlan
        if ($LASTEXITCODE -ne 0) { throw 'B 命令样例准备失败。' }
        Invoke-ParserPlan $bExecutables[0] $bPlan $bResults
        $bCaptures = foreach ($program in ($bExecutables + $bRuntime)) {
            $capturePath = Join-Path $outputDirectory ((Split-Path -Leaf $program) + '.jsonl')
            Invoke-FirmwareCapture $program $capturePath
            $capturePath
        }
        & node $bContract --check $outputDirectory $bResults @bCaptures
        if ($LASTEXITCODE -ne 0) { throw 'B 控制器、command/ack/state 与 Ajv 对照失败。' }

        foreach ($pumpGpio in @(6, 8)) {
            $activeHigh = [int]($pumpGpio -eq 6)
            $executable = Join-Path $outputDirectory "b-gpio-$pumpGpio.exe"
            & $compilerCommand.Source @common "-I$hardwareHeaders" '-DSPROUTSYNC_NODE_PROFILE_B' "-DSPROUTSYNC_PUMP_RELAY_GPIO=$pumpGpio" "-DSPROUTSYNC_PUMP_RELAY_ACTIVE_HIGH=$activeHigh" "-DSPROUTSYNC_LIGHT_RELAY_ACTIVE_HIGH=$activeHigh" (Join-Path $PSScriptRoot 'test_b_actuators.c') (Join-Path $application 'nodes/B/sproutsync_actuators.c') '-o' $executable
            if ($LASTEXITCODE -ne 0) { throw "B GPIO 主机测试编译失败（K1 GPIO$pumpGpio）。" }
            & $executable
            if ($LASTEXITCODE -ne 0) { throw "B GPIO 主机测试执行失败（K1 GPIO$pumpGpio）。" }
        }
        foreach ($role in @('A', 'C')) {
            & $compilerCommand.Source @common "-DSPROUTSYNC_NODE_PROFILE_$role" '-fsyntax-only' (Join-Path $application 'nodes/B/sproutsync_actuators.c') (Join-Path $application 'nodes/B/sproutsync_b_runtime.c')
            if ($LASTEXITCODE -ne 0) { throw "B 执行器与 $role 角色的编译隔离检查失败。" }
        }
        Write-Output 'PASS: B GPIO 和运行任务在 A/C 角色中隔离。'

        $potMonitorExecutable = Join-Path $outputDirectory 'pot-monitor.exe'
        & $compilerCommand.Source @common "-I$hardwareHeaders" '-DSPROUTSYNC_NODE_PROFILE_C' '-DSPROUTSYNC_POT_TILT_ENABLED=1' (Join-Path $PSScriptRoot 'test_pot_monitor.c') (Join-Path $application 'nodes/C/sproutsync_pot_tilt.c') '-lm' '-o' $potMonitorExecutable
        if ($LASTEXITCODE -ne 0) { throw 'C 双闪独立任务主机测试编译失败。' }
        & $potMonitorExecutable
        if ($LASTEXITCODE -ne 0) { throw 'C 双闪独立任务主机测试执行失败。' }

        $mpuExecutable = Join-Path $outputDirectory 'mpu6050.exe'
        & $compilerCommand.Source @common "-I$hardwareHeaders" (Join-Path $PSScriptRoot 'test_mpu6050.c') '-lm' '-o' $mpuExecutable
        if ($LASTEXITCODE -ne 0) { throw 'MPU6050 驱动主机测试编译失败。' }
        & $mpuExecutable
        if ($LASTEXITCODE -ne 0) { throw 'MPU6050 驱动主机测试执行失败。' }

        $soilExecutable = Join-Path $outputDirectory 'soil-adc.exe'
        & $compilerCommand.Source @common "-I$hardwareHeaders" (Join-Path $PSScriptRoot 'test_soil_adc.c') '-lm' '-o' $soilExecutable
        if ($LASTEXITCODE -ne 0) { throw '土壤湿度 ADC 驱动主机测试编译失败。' }
        & $soilExecutable
        if ($LASTEXITCODE -ne 0) { throw '土壤湿度 ADC 驱动主机测试执行失败。' }

        $sht30Executable = Join-Path $outputDirectory 'sht30.exe'
        & $compilerCommand.Source @common "-I$hardwareHeaders" (Join-Path $PSScriptRoot 'test_sht30.c') '-lm' '-o' $sht30Executable
        if ($LASTEXITCODE -ne 0) { throw 'SHT30 驱动主机测试编译失败。' }
        & $sht30Executable
        if ($LASTEXITCODE -ne 0) { throw 'SHT30 驱动主机测试执行失败。' }
    } else {
        Write-Output 'SKIP: 未指定 -CjsonDirectory，未验证真实 JSON 解析；不能据此报告全部接收测试通过。'
    }
    Write-Output "主机测试产物：$outputDirectory"
} finally {
    $env:PATH = $previousPath
    $env:TEMP = $previousTemp
    $env:TMP = $previousTmp
    [Console]::OutputEncoding = $previousConsoleEncoding
}
