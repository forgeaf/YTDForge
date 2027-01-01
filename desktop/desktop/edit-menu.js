"use strict";
// Use Electron's native edit roles instead of injecting clipboard data into
// the renderer. This respects the focused control and native clipboard.
function editMenuTemplate(params={}){
  const flags=params.editFlags||{};
  const item=(role,flag,label)=>({role,label,enabled:flags[flag]!==false});
  if(params.isEditable)return [
    item("undo","canUndo","Undo"),
    item("redo","canRedo","Redo"),
    {type:"separator"},
    item("cut","canCut","Cut"),
    item("copy","canCopy","Copy"),
    item("paste","canPaste","Paste"),
    {type:"separator"},
    item("selectAll","canSelectAll","Select All")
  ];
  if(params.selectionText)return [item("copy","canCopy","Copy")];
  return [];
}
module.exports={editMenuTemplate};
