$ErrorActionPreference='Stop'
$stamp=Get-Date -Format 'yyyyMMdd-HHmmss'
$file="krik-$stamp.dump"
docker compose exec -T db pg_dump -U krik -Fc -f "/tmp/$file" krik
if($LASTEXITCODE){throw 'Dump failed'}
$folder=Join-Path $env:LOCALAPPDATA 'KrikbuzzBackups'
New-Item -ItemType Directory -Force -Path $folder | Out-Null
docker compose cp "db:/tmp/$file" (Join-Path $folder $file)
if($LASTEXITCODE){throw 'Backup copy failed'}
$check="restore_"+(Get-Date -Format 'yyyyMMddHHmmss')
docker compose exec -T db createdb -U krik $check
if($LASTEXITCODE){throw 'Unable to create verification database'}
try {
docker compose exec -T db pg_restore --exit-on-error -U krik -d $check "/tmp/$file"
if($LASTEXITCODE){throw 'Restore failed'}
docker compose exec -T db psql -U krik -d $check -c "select count(*) deliveries,max(seq) last_seq from balls"
if($LASTEXITCODE){throw 'Restore query failed'}
Write-Output "Verified $folder\$file"
} finally {
docker compose exec -T db dropdb -U krik $check
docker compose exec -T db unlink "/tmp/$file"
}
