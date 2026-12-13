' Starts Knapsack without a console window and opens it as an app window.
' If Knapsack is already running, this just brings up a window.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = fso.GetParentFolderName(WScript.ScriptFullName)
On Error Resume Next
sh.Run "node server.js --open", 0, False
If Err.Number <> 0 Then
  MsgBox "Knapsack needs Node.js 18 or newer. Install it from https://nodejs.org and try again.", 48, "Knapsack"
End If
