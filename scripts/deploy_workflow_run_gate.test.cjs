'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const workflow=fs.readFileSync('.github/workflows/deploy.yml','utf8');
test('automatic Pages deployment checks the exact completed Bite QA workflow event, not a lagging run list',()=>{
 assert.match(workflow,/qa_run_id="\$\{\{ github\.event\.workflow_run\.id \}\}"/);
 assert.match(workflow,/actions\/runs\/\$qa_run_id/);
 assert.match(workflow,/\.name == "Bite QA" and \.head_sha == \$sha/);
 assert.match(workflow,/\.head_branch == "main" and \.event == "push"/);
 assert.match(workflow,/\.status == "completed" and \.conclusion == "success"/);
});
test('automatic release refuses stale main and checks again immediately before publication',()=>{
 assert.match(workflow,/\[\[ "\$BITE_DEPLOY_SHA" == "\$current_main" \]\] \|\| \{ echo "Stale automatic deployment skipped"/);
 assert.match(workflow,/name: Recheck latest main before automatic publication/);
 assert.match(workflow,/Main advanced; refusing stale publication/);
});
test('manual Pages release retains independent passed exact SHA QA verification',()=>{
 assert.match(workflow,/name: Require successful main QA for this exact commit/);
 assert.match(workflow,/else\n\s+# Explicit manual deployment/);
 assert.match(workflow,/runs=\$\(gh api "repos\/\$GITHUB_REPOSITORY\/actions\/runs\?head_sha=\$BITE_DEPLOY_SHA/);
 assert.match(workflow,/\.workflow_runs \| any\(\.name == "Bite QA"/);
});
test('untrusted pull requests and failed QA cannot auto-deploy',()=>{
 assert.match(workflow,/github\.event\.workflow_run\.conclusion == 'success'/);
 assert.match(workflow,/github\.event\.workflow_run\.head_branch == 'main'/);
 assert.match(workflow,/github\.event\.workflow_run\.event == 'push'/);
 assert.match(workflow,/cancel-in-progress: false/);
 assert.match(workflow,/Verify the live public build matches the approved commit/);
 assert.match(workflow,/Verify live Customer and Owner guest browser flows/);
});

test('an older automatic QA completion cannot cancel the current Pages release',t=>{
 const path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process');
 const [preflight,deploy]=workflow.split('\n  deploy:\n');
 assert.doesNotMatch(preflight,/concurrency:/);
 assert.match(deploy,/needs: release_candidate/);
 assert.match(deploy,/if: needs\.release_candidate\.outputs\.eligible == 'true'/);
 assert.match(deploy,/group: pages\s+cancel-in-progress: false/);
 const script=preflight.split('        run: |\n').at(-1);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bite-release-candidate-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const current='b'.repeat(40),old='a'.repeat(40);
 fs.writeFileSync(path.join(dir,'gh'),'#!/bin/sh\nprintf "%s\\n" "$FIXTURE_MAIN"\n',{mode:0o700});
 for(const [candidate,event,eligible] of [[current,'workflow_run',true],[old,'workflow_run',false],[old,'workflow_dispatch',true]]){
   const output=path.join(dir,'output'); fs.writeFileSync(output,'');
   const result=spawnSync('bash',['-e','-c',script],{encoding:'utf8',env:{...process.env,PATH:dir+path.delimiter+process.env.PATH,FIXTURE_MAIN:current,CANDIDATE_SHA:candidate,GITHUB_EVENT_NAME:event,GITHUB_OUTPUT:output,GITHUB_REPOSITORY:'example/bite'}});
   assert.equal(result.status,0,result.stderr);
   assert.equal(fs.readFileSync(output,'utf8').trim(),'eligible='+eligible);
 }
});
