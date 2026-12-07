param(
    [int]$Port = 8765,
    [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path

function Resolve-PythonExe {
    $candidates = @(
        "D:\evo4-ai-engine\python\cpython-3.11-windows-x86_64-none\python.exe",
        "D:\evo4-ai-engine\.venv\Scripts\python.exe"
    )
    foreach ($c in $candidates) {
        if (Test-Path $c) { return $c }
    }
    foreach ($cmd in @("py", "python", "python3")) {
        $found = Get-Command $cmd -ErrorAction SilentlyContinue
        if ($found -and $found.Source -notlike "*WindowsApps*") {
            return $found.Source
        }
    }
    throw "未找到可用的 Python 3 可执行文件，请检查本机 Python 环境。"
}

$pyExe = Resolve-PythonExe
Write-Host "使用 Python: $pyExe" -ForegroundColor Cyan

if (-not $NoBrowser) {
    Start-Job -ScriptBlock {
        param($url)
        Start-Sleep -Milliseconds 900
        Start-Process $url
    } -ArgumentList "http://127.0.0.1:$Port" | Out-Null
}

& $pyExe "$ProjectRoot\server.py" --host 0.0.0.0 --port $Port
