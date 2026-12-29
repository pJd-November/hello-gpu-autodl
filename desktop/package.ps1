$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path $PSScriptRoot -Parent)
$python = '.\.venv\Scripts\python.exe'
$base = & $python -X utf8 -c "import sys; print(sys.base_prefix)"
$bundle = (Resolve-Path -LiteralPath 'dist\bin\HelloGPU').Path
$licenses = Join-Path $bundle 'licenses'
New-Item -ItemType Directory -Path $licenses -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $base 'LICENSE.txt') -Destination (Join-Path $licenses 'Python.txt')
Copy-Item -LiteralPath (Join-Path $base 'tcl\tk8.6\license.terms') -Destination (Join-Path $licenses 'Tk.txt')
Copy-Item -LiteralPath 'desktop\requirements.txt' -Destination $licenses
foreach ($name in @('autodl-wait','docs','安装指南.html','README.md')) {
    Copy-Item -LiteralPath $name -Destination $bundle -Recurse -Force
}
& $python -c "import pathlib,zipfile; base=pathlib.Path('dist/bin/HelloGPU'); z=zipfile.ZipFile('dist/Hello-GPU.zip','w',zipfile.ZIP_DEFLATED); [z.write(p,p.relative_to(base)) for p in sorted(base.rglob('*')) if p.is_file()]; z.close()"
if ($LASTEXITCODE) {throw 'zip'}
Get-FileHash -LiteralPath 'dist\Hello-GPU.zip'
