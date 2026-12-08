"""Render read-only statements from actual G09 synthetic engine, no real network."""
from pathlib import Path
import json, subprocess, shutil
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
RUN=r'''const {createContributorShadow}=require('./growth/server/contributor-shadow.cjs');const {renderStatement}=require('./growth/server/contributor-statement.cjs');const {createHash}=require('node:crypto');const N=1000000,H='a'.repeat(64),B='b'.repeat(40),S='c'.repeat(40);const proofs={};const put=(key,v)=>(proofs[key]={fixture:true,verified:true,...v},key);let seq=0;const e=createContributorShadow({mode:'synthetic',config:{fixture:true,founder:'f',agreementVersion:'v1',agreementDigest:H,budget:100000},authenticate:async a=>({id:a,role:a==='f'?'founder':'contributor'}),evidence:async(k,r)=>proofs[r],now:()=>N});const go=(a,action,x={})=>e.dispatch(a,{request:'r'+(++seq),action,...x});(async()=>{for(const person of ['a','b']){const i=await go('f','invite',{person,role:'technology',expires:N+10000});await go(person,'join',{token:i.token,evidence:put('a-'+person,{person,founder:'f',version:'v1',digest:H,bothSigned:true,legalReviewed:true,noEquity:true,noPartnership:true,noRecruitment:true,noFee:true})});}const terms={task:'t',person:'a',title:'Sample <img src=x onerror=alert(1)>',scope:'Synthetic UI',criteria:['Test'],baseSha:B,access:'public-fork',fixed:12000,deadline:N+10000,reviewDays:7,payDays:15,revisions:1,bonus:null};let t=await go('f','offer',{...terms,evidence:put('wo',{person:'a',founder:'f',version:'v1',termsDigest:createHash('sha256').update(JSON.stringify(terms)).digest('hex'),bothSigned:true,budgetConfirmed:true})});t=await go('a','accept',{task:'t',revision:t.revision});t=await go('a','submit',{task:'t',revision:t.revision,sha:S,evidence:put('sub',{task:'t',person:'a',sha:S,forkOnly:true,syntheticTests:true,provenanceListed:true,handoverListed:true})});t=await go('f','review',{task:'t',revision:t.revision,sha:S,results:[true],reason:'Checklist met'});const a=await go('a','statement'),b=await go('b','statement'),f=await go('f','statement');await go('a','exit',{person:'a',reason:'Exit'});const ex=await go('a','statement');console.log(JSON.stringify({a:renderStatement(a),ahi:renderStatement(a,'hi'),b:renderStatement(b),f:renderStatement(f),ex:renderStatement(ex)}));})().catch(e=>{console.error(e);process.exitCode=1});'''

def run():
    html=json.loads(subprocess.check_output(['node','-e',RUN],cwd=ROOT,text=True))
    requests=[]; errors=[]; n=0
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=shutil.which('chromium'),headless=True)
        for width in (320,360,390,430,1280):
            ctx=browser.new_context(viewport={'width':width,'height':850});ctx.route('**/*',lambda r:r.abort());page=ctx.new_page();page.on('request',lambda r:requests.append(r.url));page.on('pageerror',lambda e:errors.append(str(e)))
            for key in ('a','ahi','b','f','ex'):
                page.set_content(html[key]);assert page.locator('html').get_attribute('lang')==('hi' if key=='ahi' else 'en')
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(width,key)
                assert page.locator('img,script,form,input,button').count()==0
                assert page.locator('meta[name=robots]').get_attribute('content')=='noindex,nofollow,noarchive'
                values=page.locator('.metric strong').all_text_contents()
                assert values[2:4]==['\u20b90','\u20b90']
                assert len(values)==(5 if key=='f' else 4)
                assert values[0]==('\u20b90' if key=='b' else '\u20b9120')
                assert page.locator('.task').count()==(0 if key=='b' else 1)
                if key=='ex':assert 'Revoked' in page.locator('main').inner_text()
            ctx.close();n+=1;print(f'PASS {width}px: contributor, Hindi, other contributor, founder, exit, literal content, zero actual payments')
        browser.close()
    assert not requests,requests;assert not errors,errors;n+=1;print(f'G09 Chromium {n}/{n} PASS; read-only statement renderer, no network or real Auth')
if __name__=='__main__':run()
