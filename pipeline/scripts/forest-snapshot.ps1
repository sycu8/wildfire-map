$ErrorActionPreference='Stop'
$w='node_modules/wrangler/bin/wrangler.js'

$folder="../web/output/forest-audit"
New-Item -ItemType Directory -Force $folder | Out-Null
foreach($year in 2021..(Get-Date).Year){
$step=if($year -ge 2026){1}else{4}
for($m=1;$m -le 12;$m+=$step){
$start=[datetime]::new($year,$m,1)
if($start -gt (Get-Date)){break}
$a=$start.AddHours(-7).ToString('yyyy-MM-ddTHH:mm:ssZ')
$b=$start.AddMonths($step).AddHours(-7).ToString('yyyy-MM-ddTHH:mm:ssZ')
$sql="SELECT json_array(id,province,acq_datetime_utc,lat,lon,commune_vi,district_vi,landcover_class,filter_reason,near_built_up,label,confidence,satellite) row FROM detections WHERE acq_datetime_utc>='$a' AND acq_datetime_utc<'$b' AND province IS NOT NULL"
$f="$folder/d-$year-$m.json"
node $w d1 execute vn_wildfire --remote --json --command $sql | Set-Content -LiteralPath $f -Encoding utf8
if($LASTEXITCODE){throw "failed $f"}
}}
node $w d1 execute vn_wildfire --remote --json --command "SELECT strftime('%Y',acq_datetime_utc,'+7 hours') year,count(*) n FROM detections WHERE acq_datetime_utc>='2020-12-31T17:00:00Z' AND province IS NOT NULL GROUP BY 1" | Set-Content -LiteralPath "$folder/counts.json" -Encoding utf8
if($LASTEXITCODE){throw 'count verification failed'}
