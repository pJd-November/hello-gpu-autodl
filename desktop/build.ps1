$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path $PSScriptRoot -Parent)
$python = '.\.venv\Scripts\python.exe'
New-Item -ItemType Directory -Path build -Force | Out-Null
& $python -c "from PIL import Image; Image.open('autodl-wait/icons/128.png').save('build/hello.ico',sizes=[(16,16),(32,32),(48,48),(128,128)])"
if ($LASTEXITCODE) {throw 'icon'}
& $python -m PyInstaller --noconfirm --clean --windowed --onedir --name HelloGPU --icon "$PWD\build\hello.ico" --specpath build --workpath build/freeze --distpath dist/bin --add-data "$PWD\desktop\runner.py;." --add-data "$PWD\autodl-wait\icons\128.png;." --copy-metadata paramiko --copy-metadata cryptography --copy-metadata pynacl --copy-metadata bcrypt --copy-metadata cffi --copy-metadata invoke --copy-metadata pycparser desktop/app.py
if ($LASTEXITCODE) {throw 'build'}
