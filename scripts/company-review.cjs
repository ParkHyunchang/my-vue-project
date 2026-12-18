/* eslint-disable no-console */
const { chromium } = require('playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { fixture } = require('./menus-review.cjs');
const origin='http://127.0.0.1:13100';
function syntheticReport(role,revised){
  const planning=role==='PLANNING';
  return `## 핵심 요약\n- ${planning?'소규모 검증 후 기능 확장을 결정합니다.':role+' 역할 검토를 완료했습니다.'}\n## 업무 결과\n${planning?(revised?'수정 비용 가정: 고객 5명으로 검증합니다.':'기존 비용 가정: 고객 50명으로 검증합니다.'):role+' 실제 검토 결과: 다음 역할에 전달할 범위를 확인했습니다.'}\n### 시장 현황\n일반 설명 제목은 선택안이 아닙니다.\n## 추천과 근거\n${role} 추천: 작은 범위의 검증이 비용과 불확실성을 줄입니다.\n## 대표 결정 사항\n${planning?'어떤 범위로 초기 검증을 진행할까요?\n선택안 1 | 작은 범위로 먼저 검증 [추천]\n선택안 2 | 매달 운영 비용을 먼저 계산하고 실제로 서비스를 이용할 고객을 모집한 다음 기능을 확장하는 방향으로 검증':'결정 불필요 — 기존에 선택한 방향으로 다음 검토를 진행합니다.'}`;
}
async function review(browser,width,role) {
  const page=await browser.newPage({ viewport:{width,height:860}, hasTouch:width<600, serviceWorkers:'block' });
  page.setDefaultTimeout(12000);
  const errors=[], actions=[], data={tasks:[],used:0,limit:20};
  const maintenance={tasks:[]},maintenanceActions=[],actionAttempts=[];
  let failNextRun=false,failNextRework=0;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*', async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==origin)return route.abort();
    if(!url.pathname.startsWith('/api/'))return req.method()==='GET'?route.continue():route.abort();
    if(!url.pathname.startsWith('/api/admin/company')){
      const out=await fixture(url,req,{role});
      return route.fulfill({status:out?.status||501,json:out?.data||{}});
    }
    assert.equal(role,'admin');
    if(url.pathname.endsWith('/incidents'))return route.fulfill({json:[{id:'sample',method:'GET',route:'/api/preview/{id}',status:500,count:2,lastSeenAt:new Date()}]});
    if(url.pathname.endsWith('/incidents/sample/dismiss'))return route.fulfill({json:[]});
    if(url.pathname.includes('/maintenance')){
      const match=url.pathname.match(/\/maintenance\/tasks\/(\d+)\/issues\/([^/]+)\/actions$/);
      if(match){
        const body=req.postDataJSON(),task=maintenance.tasks.find(t=>t.taskId===Number(match[1]));
        const issue=task?.issues.find(i=>String(i.id)===match[2]);
        assert.ok(issue);assert.equal(body.version,task.version);
        maintenanceActions.push(body.action);task.version++;
        if(body.action==='CREATE_FIX'){
          assert.equal(issue.fixTaskId,null);
          const id=200;
          data.tasks.unshift({id,title:'유지보수 수정: '+issue.title,brief:issue.detail,status:'ACTIVE',version:0,createdAt:new Date(),updatedAt:new Date(),history:[],activities:[],steps:['PLANNING','DESIGN','DEVELOPMENT','VERIFICATION'].map(role=>({role,report:''}))});
          issue.fixTaskId=id;
        }else{
          assert.equal(body.action,'RESOLVE');assert.ok(body.text?.trim());
          issue.status='RESOLVED';issue.resolution=body.text;issue.resolvedAt=new Date();
        }
      }
      return route.fulfill({json:maintenance});
    }
    if(url.pathname.endsWith('/routines'))return route.fulfill({json:req.method()==='POST'?[{...req.postDataJSON(),id:2}]:[]});
    if(req.method()==='POST'){
      const body=req.postDataJSON();
      if(url.pathname.endsWith('/tasks')){
        data.tasks.unshift({...body,id:7+data.tasks.length,status:'ACTIVE',createdAt:new Date(),updatedAt:new Date(),version:0,history:[],activities:[],steps:['PLANNING','DESIGN','DEVELOPMENT','VERIFICATION'].map(role=>({role,report:''}))});
      } else {
        const taskId=Number(url.pathname.match(/\/tasks\/(\d+)/)?.[1]);
        const t=data.tasks.find(task=>task.id===taskId);
        assert.ok(t,'action must target an existing task');
        actionAttempts.push(body.action);
        if(body.action==='REWORK' && failNextRework){
          const status=failNextRework;failNextRework=0;
          return route.fulfill({status,json:{message:status===409?'합성 버전 충돌: 최신 업무를 확인하세요.':'합성 회신 저장 실패'}});
        }
        assert.equal(t.version++,body.version);
        actions.push(body.action);
        const activityRole=body.role||(['RUN','CODEX_RESULT'].includes(body.action)?t.steps.find(s=>!s.report)?.role:null);
        if(body.action==='RUN' && failNextRun){
          failNextRun=false;
          t.feedback='합성 AI 제공자 오류: 재시도해 주세요.';
          t.activities.push({action:'RUN_FAILED',role:activityRole,recordedAt:new Date(),revision:null});
          return route.fulfill({json:data});
        }
        if(body.action==='APPROVE')t.status='APPROVED';
        else if(body.action==='CANCEL')t.status='CANCELED';
        else if(['REWORK','DECIDE'].includes(body.action)){
          const index=t.steps.findIndex(s=>s.role===body.role);
          assert.ok(index>=0 && t.steps[index].report);
          assert.ok(body.text?.trim());
          t.history.push({revision:t.history.length+1,steps:structuredClone(t.steps),feedback:t.feedback||'',recordedAt:new Date(),request:t.revisionBrief||''});
          t.steps=t.steps.map((s,i)=>i>index || (i===index && body.action==='REWORK')?{role:s.role,report:'',provider:''}:s);
          t.feedback=t.revisionBrief=body.text;
          t.status='ACTIVE';
        }
        else {
          assert.ok(['RUN','CODEX_RESULT'].includes(body.action));
          const step=t.steps.find(s=>!s.report);
          assert.ok(step);
          step.report=body.text||syntheticReport(step.role,t.history.length>0);
          step.provider=body.text?'CODEX_USER_SUBMITTED':'SYNTHETIC';
          if(!body.text)data.used++;
          if(t.steps.every(s=>s.report))t.status='REVIEW';
        }
        t.activities.push({action:body.action,role:activityRole,recordedAt:new Date(),revision:['REWORK','DECIDE','REVISE'].includes(body.action)?t.history.length:null});
      }
    }
    return route.fulfill({json:data});
  });
  try {
    await page.goto(origin+'/#/chat',{waitUntil:'networkidle',timeout:45000});
    const links=await page.locator('.nav-item a').evaluateAll(nodes=>nodes.map(n=>n.hash));
    const message='사진 서비스 수요 조사\n비용 비교도 포함';
    await page.locator('.chat-input').fill(message);
    if(role!=='admin'){
      assert.ok(!links.includes('#/company'));
      assert.equal(await page.locator('.draft-btn').count(),0);
      await page.goto(origin+'/#/company');
      await page.waitForURL(origin+'/#/');
      return;
    }
    assert.deepEqual(links.slice(links.indexOf('#/'),links.indexOf('#/')+3),['#/','#/company','#/chat']);
    await page.locator('.draft-btn').click();
    await page.locator('.create-card textarea').waitFor();
    assert.equal(await page.locator('.create-card textarea').inputValue(),message);
    assert.equal(await page.locator('.create-card input').inputValue(),'사진 서비스 수요 조사');
    assert.equal(data.tasks.length,0);
    assert.equal(page.url(),origin+'/#/company');
    const click=name=>page.getByRole('button',{name,exact:true}).click();
    const mobile=width<600;
    const capture=async(name,locator)=>{
      if(process.env.REVIEW_CAPTURE)await locator.screenshot({path:`${process.env.REVIEW_CAPTURE}-${width}-${name}.png`,style:'.detail-nav,.step-bar{visibility:hidden}'});
    };
    const detailVisible=async()=>{
      await page.locator('.task-detail').waitFor();
      assert.equal(await page.locator('.task-list').isVisible(),!mobile);
      if(mobile){
        for(const selector of ['.create-card','.resources','.view-tabs','.maintenance'])assert.equal(await page.locator(selector).isVisible(),false);
        assert.match(page.url(),/[?&]task=\d+/);
      } else {
        const list=await page.locator('.task-list').boundingBox(),detail=await page.locator('.task-detail').boundingBox();
        assert.ok(list && detail && list.x+list.width<=detail.x+1,'desktop keeps side-by-side list and detail');
      }
    };
    const backToList=async()=>{
      if(mobile)await click('업무 목록');
      await page.locator('.task-list').waitFor();
      if(mobile)assert.equal(await page.locator('.task-detail').isVisible(),false);
    };
    page.once('dialog',dialog=>dialog.accept());
    await click('수익형 서비스 기획 예시 불러오기');
    assert.ok((await page.locator('.create-card textarea').inputValue()).includes('손익분기점'));
    await page.locator('.create-card input').fill('모바일 업무 화면 개선');
    await page.locator('.create-card textarea').fill('업무 화면을 개발하고 검토해주세요.');
    await click('업무 등록');
    await detailVisible();
    await backToList();
    await page.locator('.task-row').filter({hasText:'모바일 업무 화면 개선'}).click();
    await detailVisible();
    await page.locator('.check input').first().check();
    await click('기획부 AI 실행');
    const planning=page.locator('.role-feedback[data-role="PLANNING"]');
    await planning.waitFor();
    assert.deepEqual(actions,['RUN']);
    assert.ok(data.tasks[0].steps[0].report);
    assert.ok(data.tasks[0].steps.slice(1).every(s=>!s.report));
    await backToList();
    assert.equal(await page.locator('.task-row .attention-badge').count(),1);
    await click('대표 확인 필요');
    assert.equal(await page.locator('.task-row').count(),1);
    await capture('list',page.locator('.task-list'));
    await click('업무 현황');
    await page.locator('.task-row').filter({hasText:'모바일 업무 화면 개선'}).click();
    await detailVisible();
    const beforeReproposal=actions.length;
    await planning.getByRole('button',{name:'다시 제안받기',exact:true}).click();
    assert.ok((await planning.locator('textarea').inputValue()).trim().length>0);
    assert.equal(actions.length,beforeReproposal,'requesting alternatives only prepares an opinion');
    await planning.locator('textarea').fill('비용 가정을 다시 검토하고 작은 범위부터 제안해 주세요.');
    if(mobile){
      await page.reload({waitUntil:'networkidle',timeout:45000});
      await detailVisible();
      assert.equal(await planning.locator('textarea').inputValue(),'비용 가정을 다시 검토하고 작은 범위부터 제안해 주세요.');
    }
    await backToList();
    await page.locator('.task-row').filter({hasText:'모바일 업무 화면 개선'}).click();
    await detailVisible();
    assert.equal(await planning.locator('textarea').inputValue(),'비용 가정을 다시 검토하고 작은 범위부터 제안해 주세요.');
    await planning.locator('.save-only summary').click();
    await planning.getByRole('button',{name:'재검토 요청',exact:true}).click();
    await page.getByRole('button',{name:'기획부 AI 실행',exact:true}).waitFor();
    assert.deepEqual(actions,['RUN','REWORK']);
    assert.ok(data.tasks[0].steps.every(s=>!s.report));
    assert.ok(data.tasks[0].history[0].steps[0].report);
    await page.locator('.check input').first().check();
    await click('기획부 AI 실행');
    await planning.waitFor();
    const insights=planning.locator('.report-insights');
    await insights.locator('.report-summary').waitFor();
    assert.ok((await insights.locator('.report-summary').innerText()).includes('소규모 검증 후 기능 확장을 결정합니다.'));
    assert.ok((await insights.locator('.report-result').innerText()).includes('수정 비용 가정: 고객 5명'));
    assert.ok((await insights.locator('.report-recommendation').innerText()).includes('작은 범위의 검증이 비용과 불확실성을 줄입니다.'));
    assert.equal(await planning.locator('.original').evaluate(node=>node.open),false);
    assert.ok((await planning.locator('.decision-question').innerText()).includes('어떤 범위로 초기 검증'));
    assert.equal(await planning.locator('.recommended-tag').count(),1);
    assert.ok(await planning.locator('.report-summary,.report-result,.report-recommendation,fieldset').evaluateAll(nodes=>nodes.every(n=>n.scrollWidth<=n.clientWidth+1 && n.getBoundingClientRect().right<=innerWidth)));
    await capture('report',insights);
    await capture('decision',planning.locator('fieldset'));
    const compare=insights.locator('.report-compare');
    await compare.waitFor();
    if(await compare.evaluate(node=>node.tagName==='DETAILS' && !node.open))await compare.locator('summary').click();
    assert.ok((await compare.locator('.removed').innerText()).includes('기존 비용 가정: 고객 50명'));
    assert.ok((await compare.locator('.added').innerText()).includes('수정 비용 가정: 고객 5명'));
    if(process.env.REVIEW_CAPTURE && width===390)await insights.screenshot({path:process.env.REVIEW_CAPTURE+'-compare.png',style:'.detail-nav,.step-bar{visibility:hidden}'});
    const choices=planning.locator('.choice');
    assert.equal(await choices.filter({hasText:'시장 현황'}).count(),0);
    assert.equal(await choices.filter({hasText:'기획 검토 보고서'}).count(),0);
    assert.equal(await choices.filter({hasText:'결론'}).count(),0);
    assert.ok(await choices.evaluateAll(nodes=>nodes.length===3 && nodes.every(n=>
      n.offsetHeight>=48 && n.scrollWidth<=n.clientWidth+1 && n.getBoundingClientRect().right<=innerWidth)));
    const pick=async index=>width<600 ? choices.nth(index).tap() : choices.nth(index).click();
    await pick(1);
    assert.ok(await planning.getByRole('radio',{name:/선택안 2/}).isChecked());
    await pick(0);
    assert.ok(await planning.getByRole('radio',{name:/선택안 1/}).isChecked());
    assert.equal(await planning.locator('input[type=radio]:checked').count(),1);
    if(process.env.CHOICE_CAPTURE) await planning.locator('fieldset').screenshot({path:'.team50-'+width+'.png'});
    await planning.locator('.save-only summary').click();
    await planning.getByRole('button',{name:'선택한 방향 저장',exact:true}).click();
    await page.getByRole('button',{name:'디자인부 AI 실행',exact:true}).waitFor();
    assert.deepEqual(actions,['RUN','REWORK','RUN','DECIDE']);
    assert.ok(data.tasks[0].steps[0].report);
    assert.ok(data.tasks[0].steps.slice(1).every(s=>!s.report));
    await page.locator('.check input').first().check();
    await click('개발 전까지 자동 진행');
    const roleReply=page.locator('.role-feedback');
    await backToList();
    await click('대표 확인 필요');
    assert.equal(await page.locator('.task-row').count(),0,'latest design report has no explicit decision options');
    await click('업무 현황');
    await page.locator('.task-row').filter({hasText:'모바일 업무 화면 개선'}).click();
    await detailVisible();
    await roleReply.getByLabel('검토할 역할').selectOption('DESIGN');
    await roleReply.locator('textarea').fill('디자인 역할 임시 의견');
    await page.locator('.workflow button').filter({hasText:'기획부'}).click();
    assert.equal(await roleReply.getByLabel('검토할 역할').inputValue(),'PLANNING');
    await roleReply.locator('textarea').fill('기획 역할 임시 의견');
    await roleReply.getByLabel('검토할 역할').selectOption('DESIGN');
    assert.equal(await roleReply.locator('textarea').inputValue(),'디자인 역할 임시 의견');
    await backToList();
    await page.locator('.task-row').filter({hasText:'모바일 업무 화면 개선'}).click();
    await detailVisible();
    assert.equal(await roleReply.getByLabel('검토할 역할').inputValue(),'DESIGN');
    assert.equal(await roleReply.locator('textarea').inputValue(),'디자인 역할 임시 의견');
    await roleReply.locator('textarea').fill('');
    await roleReply.getByLabel('검토할 역할').selectOption('PLANNING');
    assert.equal(await roleReply.locator('textarea').inputValue(),'기획 역할 임시 의견');
    await roleReply.locator('textarea').fill('');
    await roleReply.getByLabel('검토할 역할').selectOption('DESIGN');
    await page.locator('.bridge summary').click();
    const download=page.waitForEvent('download');
    await click('작업 파일 받기');
    const job=JSON.parse(fs.readFileSync(await (await download).path(),'utf8'));
    assert.equal(job.version,5);
    assert.equal(JSON.parse(require('./company-codex.cjs').run([await (await download).path()])).mode,'dry-run');
    const file=page.locator('.bridge input');
    const upload=version=>file.setInputFiles({name:'report.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({schema:1,taskId:7,version,report:'모의 결과 확인'}))});
    await upload(4);
    await page.locator('.bridge [role=alert]').waitFor();
    await upload(5);
    await click('검토한 결과 전달');
    await click('검토한 실제 개발 결과 등록');
    await page.locator('.bridge').waitFor({state:'detached'});
    await page.locator('.check input').first().check();
    await click('개발 전까지 자동 진행');
    await page.getByRole('button',{name:'업무 승인',exact:true}).waitFor();
    await backToList();
    await click('기획부');
    await page.locator('.search input').fill('존재하지 않는 검색어');
    await click('승인함');
    assert.equal(await page.locator('.search input').inputValue(),'');
    assert.equal(await page.locator('.task-row').count(),1);
    assert.equal(await page.locator('.task-row .attention-badge').count(),1);
    await page.locator('.task-row').click();
    await detailVisible();
    await page.locator('.check input').first().check();
    await click('업무 승인');
    await page.getByRole('button',{name:'업무 승인',exact:true}).waitFor({state:'detached'});
    assert.deepEqual(actions,['RUN','REWORK','RUN','DECIDE','RUN','CODEX_RESULT','RUN','APPROVE']);
    await detailVisible();
    assert.equal(await page.locator('.task-detail > header h2').textContent(),'모바일 업무 화면 개선');
    assert.ok((await page.locator('.task-detail header').innerText()).includes('승인'));
    await page.locator('.task-activity').getByText('업무 활동 이력',{exact:false}).first().click();
    assert.equal(await page.locator('.task-activity .activity-entry').count(),actions.length+1);
    if(process.env.REVIEW_CAPTURE && width===390)await page.locator('.task-activity').screenshot({path:process.env.REVIEW_CAPTURE+'-activity.png',style:'.detail-nav,.step-bar{visibility:hidden}'});
    await click('1회차 보기');
    assert.ok(await page.locator('.history [data-revision="1"]').isVisible());
    assert.deepEqual(data.tasks[0].activities.filter(a=>a.revision!==null).map(a=>[a.action,a.revision]),[['REWORK',1],['DECIDE',2]]);
    await backToList();
    if(!mobile)await click('승인함');
    assert.equal(await page.locator('.task-row').count(),0);
    assert.equal(await page.locator('.task-detail > header').count(),0);
    await page.getByText('승인 자료 활용',{exact:false}).first().click();
    await page.locator('.doc summary').first().click();
    const exported=page.waitForEvent('download');
    await click('MCP 자료 받기');
    const docs=require('./company-knowledge.cjs').load(await (await exported).path());
    assert.equal(docs[0].id,7);
    assert.ok(docs[0].report.includes('모의 결과 확인'));
    await click('새 업무에 인용');
    assert.ok((await page.locator('.create-card textarea').inputValue()).includes('모의 결과 확인'));
    await page.locator('.resources summary').first().click();
    await page.locator('.resources form input').first().fill('주간 검토');
    await page.locator('.resources form textarea').fill('수익 모델 검토');
    await page.locator('input[type=date]').fill('2099-02-01');
    await click('정기 업무 등록');
    await page.locator('.routine').waitFor();
    await page.locator('.create-card input').fill('전체 AI 검토 후 취소 확인');
    await page.locator('.create-card textarea').fill('네 역할의 보고서를 순서대로 검토할 테스트 업무입니다.');
    await click('업무 등록');
    await detailVisible();
    await page.locator('.check input').first().check();
    page.once('dialog',dialog=>dialog.accept());
    await click('마지막까지 AI 검토');
    await page.getByRole('button',{name:'업무 승인',exact:true}).waitFor();
    assert.equal(data.tasks[0].id,8);
    assert.equal(data.tasks[0].status,'REVIEW');
    assert.ok(data.tasks[0].steps.every(s=>s.report));
    for(const step of data.tasks[0].steps){
      for(const heading of ['## 핵심 요약','## 업무 결과','## 추천과 근거','## 대표 결정 사항'])assert.ok(step.report.includes(heading));
      await page.locator('.role-feedback select').selectOption(step.role);
      const report=page.locator('.role-feedback .report-insights');
      assert.ok(await report.locator('.report-result').isVisible());
      assert.ok((await report.locator('.report-recommendation').innerText()).includes(step.role+' 추천'));
      if(step.role!=='PLANNING')assert.equal(await page.locator('.role-feedback .choice').filter({hasText:/선택안 \d/}).count(),0);
    }
    assert.deepEqual(actions.slice(-4),['RUN','RUN','RUN','RUN']);
    page.once('dialog',dialog=>dialog.accept());
    await click('업무 취소');
    await page.getByRole('button',{name:'업무 취소',exact:true}).waitFor({state:'detached'});
    assert.equal(data.tasks[0].status,'CANCELED');
    assert.equal(data.tasks[1].status,'APPROVED');
    assert.equal(actions.at(-1),'CANCEL');
    await backToList();
    if(!await page.locator('.create-card input').isVisible())await page.locator('.create-card summary').click();
    await page.locator('.create-card input').fill('AI 실패 활동 이력 확인');
    await page.locator('.create-card textarea').fill('실패한 실행은 보고서나 수정 회차로 오인하지 않습니다.');
    await click('업무 등록');
    await detailVisible();
    failNextRun=true;
    await page.locator('.check input').first().check();
    await click('기획부 AI 실행');
    await page.getByText('합성 AI 제공자 오류: 재시도해 주세요.',{exact:false}).first().waitFor();
    assert.ok(data.tasks[0].steps.every(s=>!s.report));
    assert.equal(data.tasks[0].history.length,0);
    assert.equal(data.tasks[0].activities[0].action,'RUN_FAILED');
    assert.equal(data.tasks[0].activities[0].revision,null);
    await page.locator('.task-activity').getByText('업무 활동 이력',{exact:false}).first().click();
    assert.equal(await page.locator('.task-activity .activity-entry').count(),2);
    assert.equal(await page.locator('.task-activity .activity-entry').filter({hasText:'실행 실패'}).count(),1);
    data.tasks.unshift({id:100,title:'예전 체크리스트 보고서',brief:'공통 형식 도입 이전 자료',status:'ACTIVE',version:0,history:[],activities:[],createdAt:new Date(),updatedAt:new Date(),steps:['PLANNING','DESIGN','DEVELOPMENT','VERIFICATION'].map(role=>({role,report:role==='PLANNING'?'# 검토 체크리스트\n- [ ] 대상 사용자 확인\n- [ ] 비용 자료 확인':'',provider:'SYNTHETIC_LEGACY'}))});
    await page.reload({waitUntil:'networkidle',timeout:45000});
    await backToList();
    await click('업무 현황');
    await page.locator('.task-row').filter({hasText:'예전 체크리스트 보고서'}).click();
    await detailVisible();
    assert.equal(await page.locator('.role-feedback .original').evaluate(node=>node.open),true);
    assert.ok((await page.locator('.role-feedback .original').innerText()).includes('대상 사용자 확인'));
    assert.equal(await page.locator('.role-feedback .choice').filter({hasText:/선택안 \d/}).count(),0);
    // Reply-and-run must never execute after a rejected save, and rapid clicks
    // must produce one save followed by exactly one role run.
    const replyPanel=page.locator('.role-feedback');
    for(const status of [500,409]){
      await replyPanel.locator('textarea').fill('실패 시 실행하지 않는 회신 '+status);
      await replyPanel.locator('.reply-consent input').check();
      failNextRework=status;
      const before=actionAttempts.length;
      const rejected=page.waitForResponse(r=>r.url().includes('/tasks/100/actions') && r.status()===status);
      await replyPanel.getByRole('button',{name:'회신하고 다시 작업',exact:true}).click();
      await rejected;
      await page.locator('.reply-progress').filter({hasText:/중단|실패|확인/}).waitFor();
      assert.deepEqual(actionAttempts.slice(before),['REWORK']);
      assert.equal(data.tasks.find(t=>t.id===100).version,0);
    }
    await replyPanel.locator('textarea').fill('체크리스트를 실제 결과와 근거로 다시 작성해 주세요.');
    await replyPanel.locator('.reply-consent input').check();
    const replyStart=actionAttempts.length;
    await replyPanel.getByRole('button',{name:'회신하고 다시 작업',exact:true}).evaluate(button=>{button.click();button.click();});
    await page.locator('.reply-progress').filter({hasText:'작업 완료'}).waitFor();
    assert.deepEqual(actionAttempts.slice(replyStart),['REWORK','RUN']);
    assert.ok(data.tasks.find(t=>t.id===100).steps[0].report.includes('## 업무 결과'));
    assert.equal(data.tasks.find(t=>t.id===100).history.length,1);
    await detailVisible();
    if(process.env.REVIEW_CAPTURE && width===390)await page.locator('.reply-progress').screenshot({path:process.env.REVIEW_CAPTURE+'-progress.png',style:'.detail-nav,.step-bar{visibility:hidden}'});
    const nextStart=actionAttempts.length;
    await replyPanel.getByRole('radio').first().check();
    await replyPanel.locator('.reply-consent input').check();
    await replyPanel.getByRole('button',{name:'회신하고 다음 단계 실행',exact:true}).click();
    await page.locator('.reply-progress').filter({hasText:'디자인부 작업 완료'}).waitFor();
    assert.deepEqual(actionAttempts.slice(nextStart),['DECIDE','RUN']);
    assert.ok(data.tasks.find(t=>t.id===100).steps[1].report.includes('## 업무 결과'));
    // Maintenance is an explicit, mocked review of approved work, not a
    // production health probe. Follow-up work and resolution remain separate.
    const approved=data.tasks.find(t=>t.status==='APPROVED');
    maintenance.tasks=[{taskId:approved.id,title:approved.title,version:approved.version,lastCheckedAt:new Date(),issues:[{id:'missing-evidence',code:'VERIFICATION_EVIDENCE_MISSING',title:'검증 근거 재확인',detail:'합성 점검: 검증 근거를 보완해야 합니다.',status:'OPEN',detectedAt:new Date(),resolvedAt:null,resolution:null,fixTaskId:null}]}];
    await backToList();
    const maintenancePanel=page.locator('.maintenance');
    if(!await maintenancePanel.evaluate(node=>node.open))await maintenancePanel.locator('summary').click();
    await maintenancePanel.getByRole('button',{name:'지금 점검',exact:true}).click();
    const issue=maintenancePanel.locator('.maintenance-issue').filter({hasText:'검증 근거 재확인'});
    await issue.waitFor();
    if(process.env.REVIEW_CAPTURE && width===390)await issue.screenshot({path:process.env.REVIEW_CAPTURE+'-issue.png',style:'.detail-nav,.step-bar{visibility:hidden}'});
    assert.ok(await issue.getByRole('button',{name:'해결 처리',exact:true}).isDisabled());
    await issue.getByRole('button',{name:'수정 업무 만들기',exact:true}).click();
    await page.locator('.task-detail').filter({hasText:'유지보수 수정: 검증 근거 재확인'}).waitFor();
    await detailVisible();
    assert.deepEqual(maintenanceActions,['CREATE_FIX']);
    assert.equal(maintenance.tasks[0].issues[0].status,'OPEN');
    await backToList();
    if(!await maintenancePanel.evaluate(node=>node.open))await maintenancePanel.locator('summary').click();
    await issue.locator('textarea').fill('합성 수정 업무와 검증 근거를 확인했습니다.');
    const resolved=page.waitForResponse(r=>r.url().includes('/maintenance/tasks/') && r.request().postDataJSON()?.action==='RESOLVE');
    await issue.getByRole('button',{name:'해결 처리',exact:true}).click();
    await resolved;
    assert.deepEqual(maintenanceActions,['CREATE_FIX','RESOLVE']);
    assert.equal(maintenance.tasks[0].issues[0].status,'RESOLVED');
    await maintenancePanel.getByRole('button',{name:'오류 수정 지시 작성'}).click();
    assert.ok((await page.locator('.create-card textarea').inputValue()).includes('/api/preview/{id} HTTP 500'));
    await maintenancePanel.getByRole('button',{name:'알림 닫기'}).click();
    await maintenancePanel.getByRole('button',{name:'알림 닫기'}).waitFor({state:'detached'});
    if(process.env.COMPANY_CAPTURE) await page.screenshot({path:'.team47-'+width+'.png'});
    assert.deepEqual(errors,[]);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
    console.log(width,role,actions.join(','));
  } catch(e){console.error(page.url(),(await page.locator('body').innerText()).slice(-700),errors);throw e;}
  finally {await page.close();}
}
(async()=>{
  const browser=await chromium.launch({headless:true,...(fs.existsSync(chromium.executablePath())?{}:{channel:'msedge'})});
  try{for(const w of [390,320,1280])await review(browser,w,'admin');await review(browser,390,'user');}
  finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
