# Runs C:\at\job.ps1 in the interactive desktop session (started by the ATJob scheduled task).
# Output: C:\at\job.out; completion marker: C:\at\job.done (exit status text).
Remove-Item C:\at\job.done -ErrorAction SilentlyContinue
try {
  & C:\at\job.ps1 *> C:\at\job.out
  "ok" | Set-Content C:\at\job.done
} catch {
  $_ | Out-String | Add-Content C:\at\job.out
  "error" | Set-Content C:\at\job.done
}
