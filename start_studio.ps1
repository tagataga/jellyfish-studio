param(
    [int]$Port = 8765,
    [switch]$Lan,
    [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path

function Resolve-PythonExe {
    if ($env:JELLYFISH_PYTHON -and (Test-Path $env:JELLYFISH_PYTHON)) {
        return $env:JELLYFISH_PYTHON
    }
    $venvPy = Join-Path $ProjectRoot ".venv\Scripts\python.exe"
    if (Test-Path $venvPy) {
        return $venvPy
    }
    foreach ($cmd in @("py", "python", "python3")) {
        $found = Get-Command $cmd -ErrorAction SilentlyContinue
        if ($found -and $found.Source -notlike "*WindowsApps*") {
            return $found.Source
        }
    }
    throw "未找到可用的 Python 3 可执行文件，请安装 Python 3.10+ 或设置 JELLYFISH_PYTHON。"
}

$pyExe = Resolve-PythonExe
$bindHost = if ($Lan) { "0.0.0.0" } else { "127.0.0.1" }
Write-Host "Jellyfish Studio · Python: $pyExe (http://${bindHost}:$Port)" -ForegroundColor Cyan

if (-not $NoBrowser) {
    Start-Job -ScriptBlock {
        param($url)
        Start-Sleep -Milliseconds 900
        Start-Process $url
    } -ArgumentList "http://127.0.0.1:$Port" | Out-Null
}

& $pyExe "$ProjectRoot\server.py" --host $bindHost --port $Port
