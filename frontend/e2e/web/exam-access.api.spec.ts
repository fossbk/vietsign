import {test,expect,fixture} from './support';
import {base,questionsURL,auth,db,examFixture,answersFor,practiceAttempt} from './exam.support';

for(const key of ['student','teacher','leftStudent'])test(`EXAM-READ-01 @api ${key} lists and filters do not expose another class`,async({request})=>{
  const exam=await examFixture(`outside-${key}`,'B');const headers=await auth(request,key);
  for(const path of ['',`?class_room_ids=${fixture.classes.B}`,`/classroom/${fixture.classes.B}`,`/creator/${fixture.users.otherTeacher.id}`,'/type/MULTIPLE_CHOICE']){
    const response=await request.get(`${base}${path}`,{headers});expect(response.status()).toBe(200);const body=await response.json();expect(body.data.map((e:any)=>e.exam_id)).not.toContain(exam.id);
    if(path.includes('class_room_ids'))expect(body.total).toBe(0);
  }
});

test('EXAM-READ-02 @api detail hides answer keys until an own submission exists',async({request})=>{
  const exam=await examFixture('answer-key');const headers=await auth(request);
  const response=await request.get(`${base}/${exam.id}`,{headers});expect(response.status()).toBe(200);
  const body=await response.json();
  for(const q of body.data.questionsList){expect(q).not.toHaveProperty('explanation');for(const a of q.answerResList)expect(a).not.toHaveProperty('correct');}
  expect((await request.get(`${base}/${exam.id}/review/${fixture.users.student.id}`,{headers})).status()).toBe(404);
  const teacher=await request.get(`${base}/${exam.id}`,{headers:await auth(request,'teacher')});expect((await teacher.json()).data.questionsList[0].answerResList[0]).toHaveProperty('correct');
});

test('EXAM-READ-03 @api foreign and former members cannot read or submit an exam',async({request})=>{
  const exam=await examFixture('deny-read');
  for(const key of ['otherStudent','otherTeacher','leftStudent']){
    const headers=await auth(request,key);expect((await request.get(`${base}/${exam.id}`,{headers})).status()).toBe(403);
    expect((await request.post(`${base}/${exam.id}/submit`,{headers,data:{answers:answersFor(exam)}})).status()).toBe(403);
  }
});

test('EXAM-WRITE-01 @api teachers cannot create, edit or delete exams in another class',async({request})=>{
  const exam=await examFixture('foreign-write','B');const headers=await auth(request,'teacher');
  expect((await request.post(base,{headers,data:{name:'forbidden',class_room_id:fixture.classes.B,exam_type:'MULTIPLE_CHOICE',question_ids:[exam.questions[0].id]}})).status()).toBe(403);
  expect((await request.put(`${base}/${exam.id}`,{headers,data:{name:'forbidden',class_room_id:fixture.classes.A}})).status()).toBe(403);
  expect((await request.delete(`${base}/${exam.id}`,{headers})).status()).toBe(403);
});

test('EXAM-WRITE-02 @api mappings cannot copy foreign questions or partially replace valid questions',async({request})=>{
  const own=await examFixture('own-mapping');const other=await examFixture('foreign-mapping','B');const headers=await auth(request,'teacher');
  expect((await request.put(`${base}/${own.id}`,{headers,data:{name:'changed',question_ids:[own.questions[0].id,other.questions[0].id]}})).status()).toBe(403);
  const connection=await db();try{const [rows]=await connection.query('SELECT question_id FROM question_exam_mapping WHERE exam_id=?',[own.id]);expect(rows.map((r:any)=>r.question_id)).toEqual(own.questions.map(q=>q.id));const [[row]]=await connection.query('SELECT name FROM exam WHERE exam_id=?',[own.id]);expect(row.name).toBe(own.name);}finally{await connection.end();}
});

test('EXAM-SUBMIT-01 @api score is computed from answers and identity cannot be forged',async({request})=>{
  const exam=await examFixture('score');const headers=await auth(request);
  expect((await request.post(`${base}/${exam.id}/submit`,{headers,data:{student_id:fixture.users.otherStudent.id,answers:answersFor(exam)}})).status()).toBe(403);
  const response=await request.post(`${base}/${exam.id}/submit`,{headers,data:{score:999,isCorrect:true,answers:[{questionId:exam.questions[0].id,selectedAnswers:exam.questions[0].correct,isCorrect:false}]}});
  expect(response.status()).toBe(201);expect((await response.json()).data.score).toBe(5);
});

test('EXAM-SUBMIT-02 @api concurrent retries with one request ID create one attempt; another ID permits redo',async({request})=>{
  const exam=await examFixture('retry');const headers=await auth(request);const data={requestId:'retry-one',answers:answersFor(exam)};
  const responses=await Promise.all([request.post(`${base}/${exam.id}/submit`,{headers,data}),request.post(`${base}/${exam.id}/submit`,{headers,data})]);
  expect(responses.map(r=>r.status())).toEqual([201,201]);const bodies=await Promise.all(responses.map(r=>r.json()));expect(bodies[0].data.attemptId).toBe(bodies[1].data.attemptId);
  expect((await request.post(`${base}/${exam.id}/submit`,{headers,data:{...data,answers:[]}})).status()).toBe(409);
  expect((await request.post(`${base}/${exam.id}/submit`,{headers,data:{...data,requestId:'redo-two'}})).status()).toBe(201);
  const connection=await db();try{const [[row]]=await connection.query('SELECT COUNT(*) n FROM exam_attempt WHERE exam_id=?',[exam.id]);expect(row.n).toBe(2);const [[summary]]=await connection.query('SELECT COUNT(*) n FROM user_exam_mapping WHERE exam_id=?',[exam.id]);expect(summary.n).toBe(1);}finally{await connection.end();}
});

test('EXAM-SUBMIT-03 @api malformed answers and foreign answer IDs are rejected without writes',async({request})=>{
  const exam=await examFixture('invalid-answers');const headers=await auth(request);const q=exam.questions[0];
  for(const answers of [{},[{questionId:q.id,selectedAnswers:[exam.questions[1].answers[0]]}],[{questionId:q.id,selectedAnswers:q.correct},{questionId:q.id,selectedAnswers:[]}],[{questionId:`${q.id}junk`,selectedAnswers:q.correct}],[{questionId:q.id,selectedAnswers:q.answers}]]){
    expect((await request.post(`${base}/${exam.id}/submit`,{headers,data:{answers}})).status()).toBe(400);
  }
  const connection=await db();try{const [[row]]=await connection.query('SELECT COUNT(*) n FROM exam_attempt WHERE exam_id=?',[exam.id]);expect(row.n).toBe(0);}finally{await connection.end();}
});

test('EXAM-RESULT-01 @api students see only own results while assigned teachers can review',async({request})=>{
  const exam=await examFixture('results');const student=await auth(request);const peer=await auth(request,'peerStudent');
  expect((await request.post(`${base}/${exam.id}/submit`,{headers:student,data:{answers:answersFor(exam)}})).status()).toBe(201);
  expect((await request.post(`${base}/${exam.id}/submit`,{headers:peer,data:{answers:[]}})).status()).toBe(201);
  const own=await request.get(`${base}/${exam.id}/results`,{headers:student});expect((await own.json()).data.every((a:any)=>a.user_id===fixture.users.student.id)).toBe(true);
  for(const path of [`/${exam.id}/results?student_id=${fixture.users.peerStudent.id}`,`/${exam.id}/review/${fixture.users.peerStudent.id}`,`/student/${fixture.users.peerStudent.id}/attempts`])expect((await request.get(`${base}${path}`,{headers:student})).status()).toBe(403);
  expect((await request.get(`${base}/${exam.id}/review/${fixture.users.student.id}`,{headers:await auth(request,'teacher')})).status()).toBe(200);
  expect((await request.get(`${base}/${exam.id}/review/${fixture.users.student.id}`,{headers:await auth(request,'otherTeacher')})).status()).toBe(403);
});

test('EXAM-GRADE-01 @api learners and unrelated teachers cannot mark practical work',async({request})=>{
  const exam=await examFixture('grade-deny','A',true);await practiceAttempt(exam,fixture.users.student.id);
  for(const key of ['student','peerTeacher','otherTeacher'])expect((await request.post(`${base}/mark-practice`,{headers:await auth(request,key),data:{examId:exam.id,userId:fixture.users.student.id,score:10,details:[{isCorrect:true}]}})).status()).toBe(403);
});

test('QUESTION-01 @api students cannot bypass exam answer hiding through question-bank endpoints',async({request})=>{
  const exam=await examFixture('question-leak');const headers=await auth(request);
  for(const path of ['',`/${exam.questions[0].id}`,`/classroom/${fixture.classes.A}`,`/creator/${fixture.users.teacher.id}`,'/search/by-content?content=Question','/statistics'])expect((await request.get(`${questionsURL}${path}`,{headers})).status()).toBe(403);
});

test('EXAM-WRITE-03 @api assigned teacher can create, rename and delete an unused exam',async({request})=>{
  const source=await examFixture('crud-source');const headers=await auth(request,'teacher');
  const created=await request.post(base,{headers,data:{name:'CRUD exam',class_room_id:fixture.classes.A,exam_type:'MULTIPLE_CHOICE',question_ids:source.questions.map(q=>q.id)}});
  expect(created.status()).toBe(201);const id=(await created.json()).data.id;
  expect((await request.put(`${base}/${id}`,{headers,data:{name:'Renamed exam'}})).status()).toBe(200);
  const read=await request.get(`${base}/${id}`,{headers});expect((await read.json()).data.name).toBe('Renamed exam');
  expect((await request.delete(`${base}/${id}`,{headers})).status()).toBe(200);
  expect((await request.get(`${base}/${id}`,{headers})).status()).toBe(404);
});

test('EXAM-WRITE-04 @api submissions preserve questions and exam structure against later edits',async({request})=>{
  const exam=await examFixture('freeze');const headers=await auth(request,'teacher');
  expect((await request.post(`${base}/${exam.id}/submit`,{headers:await auth(request),data:{answers:answersFor(exam)}})).status()).toBe(201);
  expect((await request.put(`${base}/${exam.id}`,{headers,data:{question_ids:[]}})).status()).toBe(409);
  expect((await request.delete(`${base}/${exam.id}`,{headers})).status()).toBe(409);
  expect((await request.put(`${questionsURL}/${exam.questions[0].id}`,{headers,data:{content:'changed'}})).status()).toBe(409);
  expect((await request.delete(`${questionsURL}/${exam.questions[0].id}`,{headers})).status()).toBe(409);
  const review=await request.get(`${base}/${exam.id}/review/${fixture.users.student.id}`,{headers});const data=(await review.json()).data;
  expect(data.score).toBe(10);expect(data.questions).toHaveLength(2);expect(data.questions[0].content).toBe('Question freeze 1');
});

test('EXAM-LIST-02 @api latest score appears once after redo and pagination totals stay consistent',async({request})=>{
  const exam=await examFixture('latest-score');const headers=await auth(request);
  for(const answers of [answersFor(exam),[]])expect((await request.post(`${base}/${exam.id}/submit`,{headers,data:{answers}})).status()).toBe(201);
  const listed=await request.get(`${base}?studentId=${fixture.users.student.id}&limit=1000`,{headers});const body=await listed.json();
  expect(body.data.filter((e:any)=>e.exam_id===exam.id)).toHaveLength(1);expect(body.data.find((e:any)=>e.exam_id===exam.id).user_score).toBe(0);expect(body.total).toBe(body.data.length);
  const page=await request.get(`${base}?limit=2&offset=1`,{headers});expect((await page.json()).data.map((e:any)=>e.exam_id)).toEqual(body.data.slice(1,3).map((e:any)=>e.exam_id));
  const attempts=await request.get(`${base}/student/${fixture.users.student.id}/attempts?limit=1`,{headers});const attemptBody=await attempts.json();expect(attemptBody.data).toHaveLength(1);expect(attemptBody.total).toBeGreaterThan(1);
  expect((await request.get(`${base}?studentId=${fixture.users.peerStudent.id}`,{headers})).status()).toBe(403);
});

test('EXAM-READ-04 @api scoped statistics and managers use the same class boundary',async({request})=>{
  const a=await examFixture('manager-a');const b=await examFixture('manager-b','B');
  for(const key of ['schoolAdmin','centerAdmin']){
    const headers=await auth(request,key);expect((await request.get(`${base}/${a.id}`,{headers})).status()).toBe(200);expect((await request.get(`${base}/${b.id}`,{headers})).status()).toBe(403);
    const stats=await request.get(`${base}/statistics?classroom_id=${fixture.classes.B}`,{headers});expect((await stats.json()).data.total).toBe(0);
  }
  const headers=await auth(request,'admin');expect((await request.get(`${base}/${b.id}`,{headers})).status()).toBe(200);
});

test('QUESTION-02 @api teacher CRUD uses actual creator and preserves answer correctness on edit',async({request})=>{
  const headers=await auth(request,'teacher');
  const response=await request.post(questionsURL,{headers,data:{content:'CRUD question',classroomId:fixture.classes.A,creatorId:fixture.users.otherTeacher.id,questionType:'ONE_ANSWER',answerReqs:[{content:'yes',correct:true},{content:'no',correct:false}]}});
  expect(response.status()).toBe(201);const id=(await response.json()).data.id;
  const read=await request.get(`${questionsURL}/${id}`,{headers});const created=(await read.json()).data;expect(String(created.created_by)).toBe(String(fixture.users.teacher.id));expect(created.answerResList.map((a:any)=>Number(a.correct))).toEqual([1,0]);
  expect((await request.put(`${questionsURL}/${id}`,{headers,data:{content:'Edited question',answers:[{content:'new no',correct:false},{content:'new yes',correct:true}]}})).status()).toBe(200);
  const changed=(await (await request.get(`${questionsURL}/${id}`,{headers})).json()).data;expect(changed.content).toBe('Edited question');expect(changed.answerResList.map((a:any)=>Number(a.correct))).toEqual([0,1]);
  expect((await request.delete(`${questionsURL}/${id}`,{headers})).status()).toBe(200);expect((await request.get(`${questionsURL}/${id}`,{headers})).status()).toBe(404);
});

test('QUESTION-03 @api teacher cannot read or mutate another class question bank',async({request})=>{
  const other=await examFixture('foreign-bank','B');const headers=await auth(request,'teacher');const id=other.questions[0].id;
  for(const path of ['',`/creator/${fixture.users.otherTeacher.id}`,`/classroom/${fixture.classes.B}`,'/search/by-content?content=foreign-bank']){
    const response=await request.get(`${questionsURL}${path}`,{headers});expect(response.status()).toBe(200);expect((await response.json()).data.map((q:any)=>q.question_id)).not.toContain(id);
  }
  expect((await request.get(`${questionsURL}/${id}`,{headers})).status()).toBe(403);
  expect((await request.put(`${questionsURL}/${id}`,{headers,data:{content:'overwrite',class_room_id:fixture.classes.A}})).status()).toBe(403);
  expect((await request.delete(`${questionsURL}/${id}`,{headers})).status()).toBe(403);
  expect((await request.post(questionsURL,{headers,data:{content:'foreign',classroomId:fixture.classes.B}})).status()).toBe(403);
});

test('EXAM-GRADE-02 @api assigned teacher grades the exact attempt; score comes from decisions',async({request})=>{
  const exam=await examFixture('grade-ok','A',true);const attemptId=await practiceAttempt(exam,fixture.users.student.id);const headers=await auth(request,'teacher');
  const read=await request.get(`${base}/practice-submission/${exam.id}/${fixture.users.student.id}`,{headers});expect(read.status()).toBe(200);const rows=(await read.json()).data;
  const response=await request.post(`${base}/mark-practice`,{headers,data:{examId:exam.id,userId:fixture.users.student.id,attemptId,score:0,details:rows.map((r:any)=>({id:r.id,isCorrect:true}))}});
  expect(response.status()).toBe(200);expect((await response.json()).data.score).toBe(10);
  const connection=await db();try{const [[row]]=await connection.query('SELECT score,finished_at FROM exam_attempt WHERE attempt_id=?',[attemptId]);expect(row.score).toBe(10);const [[summary]]=await connection.query('SELECT score FROM user_exam_mapping WHERE exam_id=? AND user_id=?',[exam.id,fixture.users.student.id]);expect(summary.score).toBe(10);}finally{await connection.end();}
});

test('EXAM-GRADE-03 @api stale, fabricated and malformed grading never creates or changes an attempt',async({request})=>{
  const exam=await examFixture('grade-validation','A',true);const old=await practiceAttempt(exam,fixture.users.student.id);const latest=await practiceAttempt(exam,fixture.users.student.id);const headers=await auth(request,'teacher');
  const rows=(await (await request.get(`${base}/practice-submission/${exam.id}/${fixture.users.student.id}`,{headers})).json()).data;
  const data={examId:exam.id,userId:fixture.users.student.id,attemptId:latest,score:10,details:rows.map((r:any)=>({id:r.id,isCorrect:true}))};
  expect((await request.post(`${base}/mark-practice`,{headers,data:{...data,attemptId:old}})).status()).toBe(409);
  expect((await request.post(`${base}/mark-practice`,{headers,data:{...data,userId:fixture.users.peerStudent.id}})).status()).toBe(404);
  for(const invalid of [{score:11},{score:'10'},{details:[]},{details:[{id:999999,isCorrect:true}]},{details:[{id:rows[0].id,isCorrect:'true'}]}])expect((await request.post(`${base}/mark-practice`,{headers,data:{...data,...invalid}})).status()).toBe(400);
  const connection=await db();try{const [attempts]=await connection.query('SELECT score FROM exam_attempt WHERE exam_id=?',[exam.id]);expect(attempts).toHaveLength(2);expect(attempts.every((a:any)=>a.score===null)).toBe(true);}finally{await connection.end();}
});

test('EXAM-GRADE-04 @api submission lists and practice detail never expose foreign work',async({request})=>{
  const exam=await examFixture('practice-private','A',true);await practiceAttempt(exam,fixture.users.student.id);
  for(const key of ['peerStudent','otherTeacher','leftStudent'])expect((await request.get(`${base}/practice-submission/${exam.id}/${fixture.users.student.id}`,{headers:await auth(request,key)})).status()).toBe(403);
  expect((await request.get(`${base}/practical-submissions`,{headers:await auth(request)})).status()).toBe(403);
  const other=await request.get(`${base}/practical-submissions`,{headers:await auth(request,'otherTeacher')});expect(other.status()).toBe(200);expect((await other.json()).data.map((r:any)=>r.exam_id)).not.toContain(exam.id);
});

test('EXAM-VALIDATE-01 @api invalid IDs and pagination return client errors',async({request})=>{
  const headers=await auth(request,'teacher');
  for(const path of ['/1junk','/0','?limit=-1','?limit=10001','?offset=-1','?class_room_ids=1junk'])expect((await request.get(`${base}${path}`,{headers})).status()).toBe(400);
  expect((await request.get(`${questionsURL}/1junk`,{headers})).status()).toBe(400);
});

test('EXAM-AUTH-01 @api anonymous callers cannot read or write exam data',async({request})=>{
  for(const path of [base,`${base}/1`,`${base}/1/results`,`${base}/1/review/1`,`${base}/practical-submissions`,questionsURL])expect((await request.get(path)).status()).toBe(401);
  expect((await request.post(`${base}/1/submit`,{data:{answers:[]}})).status()).toBe(401);
  expect((await request.post(`${base}/mark-practice`,{data:{examId:1,userId:1,score:10}})).status()).toBe(401);
});

test('EXAM-READ-05 @api classless private exams belong to their creator; public exams still hide keys',async({request})=>{
  const exam=await examFixture('classless','B');const connection=await db();
  try{
    await connection.query('UPDATE exam SET class_room_id=NULL WHERE exam_id=?',[exam.id]);
    expect((await request.get(`${base}/${exam.id}`,{headers:await auth(request)})).status()).toBe(403);
    expect((await request.get(`${base}/${exam.id}`,{headers:await auth(request,'otherTeacher')})).status()).toBe(200);
    await connection.query('UPDATE exam SET is_private=0 WHERE exam_id=?',[exam.id]);
    const response=await request.get(`${base}/${exam.id}`,{headers:await auth(request)});expect(response.status()).toBe(200);expect((await response.json()).data.questionsList[0].answerResList[0]).not.toHaveProperty('correct');
    expect((await request.put(`${base}/${exam.id}`,{headers:await auth(request,'teacher'),data:{name:'not owner'}})).status()).toBe(403);
  }finally{await connection.end();}
});

test('EXAM-SUBMIT-04 @api rerunning the migration preserves durable retry records',async({request})=>{
  const exam=await examFixture('migration-retry');const headers=await auth(request);const data={requestId:'persistent-retry',answers:answersFor(exam)};
  const first=await request.post(`${base}/${exam.id}/submit`,{headers,data});expect(first.status()).toBe(201);const attemptId=(await first.json()).data.attemptId;
  const sql=require('node:fs').readFileSync(require('node:path').resolve(__dirname,'../../../database/migrations/20261203_add_exam_submission_request.sql'),'utf8');
  const connection=await db();try{await connection.query(sql);await connection.query(sql);}finally{await connection.end();}
  const retried=await request.post(`${base}/${exam.id}/submit`,{headers,data});expect(retried.status()).toBe(201);expect((await retried.json()).data.attemptId).toBe(attemptId);
});
