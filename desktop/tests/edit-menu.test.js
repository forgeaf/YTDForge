"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const {editMenuTemplate}=require("../desktop/edit-menu");
test("native context menu provides common edit actions and follows availability",()=>{
  const editFlags={canUndo:false,canRedo:false,canCut:false,canCopy:false,canPaste:true,canSelectAll:true};
  const menu=editMenuTemplate({isEditable:true,editFlags});
  const actions=menu.filter(x=>x.role);
  assert.deepEqual(actions.map(x=>x.role),["undo","redo","cut","copy","paste","selectAll"]);
  assert.equal(actions.find(x=>x.role==="paste").enabled,true);
  assert.equal(actions.find(x=>x.role==="cut").enabled,false);
  assert.equal(actions.find(x=>x.role==="selectAll").enabled,true);
  assert.equal(menu.filter(x=>x.type==="separator").length,2);
});
test("readonly selected text offers copy, no write actions; blank page offers none",()=>{
  assert.deepEqual(editMenuTemplate({selectionText:"some text",editFlags:{canCopy:true}}),[{role:"copy",label:"Copy",enabled:true}]);
  assert.deepEqual(editMenuTemplate({isEditable:false,selectionText:""}),[]);
});
