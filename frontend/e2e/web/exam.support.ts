import { fixture,expect,apiToken } from './support';
import type {APIRequestContext} from '@playwright/test';
export const base=`${fixture.apiURL}/teaching-management/exams`;
export const questionsURL=`${fixture.apiURL}/teaching-management/questions`;
export const auth=async(request:APIRequestContext,key='student')=>({Authorization:`Bearer ${await apiToken(request,key)}`});
export async function db(){return require('../../../backend/node_modules/mysql2/promise').createConnection({host:'127.0.0.1',port:fixture.ports.db,user:'root',password:fixture.dbPassword,database:fixture.database});}
export async function examFixture(name:string,classKey='A',practice=false){
  const connection=await db();
  try{
    const teacher=classKey==='B'?fixture.users.otherTeacher.id:fixture.users.teacher.id;
    const [exam]=await connection.query('INSERT INTO exam (name,class_room_id,is_private,created_by) VALUES (?,?,1,?)',[`E2E ${name}`,fixture.classes[classKey],String(teacher)]);
    const questions:any[]=[];
    if(practice){
      await connection.query('INSERT INTO vocabulary_exam_mapping (exam_id,vocabulary_id,content) VALUES (?,?,?)',[exam.insertId,fixture.vocabularies[classKey],`Practice ${name}`]);
    }else for(let i=0;i<2;i++){
      const [question]=await connection.query('INSERT INTO question (content,explanation,class_room_id,question_type,file_type,created_by) VALUES (?,?,?,?,?,?)',[`Question ${name} ${i+1}`,`Secret explanation ${name}`,fixture.classes[classKey],i===0?'ONE_ANSWER':'MULTIPLE_ANSWERS','TEXT',String(teacher)]);
      const answers:number[]=[];
      for(let j=0;j<3;j++){const [answer]=await connection.query('INSERT INTO answer (question_id,content,is_correct) VALUES (?,?,?)',[question.insertId,`Option ${i+1}-${j+1}`,j===0||(i===1&&j===1)?1:0]);answers.push(answer.insertId);}
      await connection.query('INSERT INTO question_exam_mapping (exam_id,question_id) VALUES (?,?)',[exam.insertId,question.insertId]);
      questions.push({id:question.insertId,answers,correct:i===0?[answers[0]]:[answers[0],answers[1]]});
    }
    return {id:exam.insertId,name:`E2E ${name}`,questions};
  }finally{await connection.end();}
}
export const answersFor=(exam:any)=>exam.questions.map((q:any)=>({questionId:q.id,selectedAnswers:q.correct}));
export async function practiceAttempt(exam:any,userId:number){
  const connection=await db();
  try{
    const [attempt]=await connection.query('INSERT INTO exam_attempt (exam_id,user_id,finished_at) VALUES (?,?,NOW())',[exam.id,userId]);
    await connection.query('INSERT INTO question_exam_user_mapping (exam_id,user_id,attempt_id,question_id) VALUES (?,?,?,?)',[exam.id,userId,attempt.insertId,fixture.vocabularies.A]);
    return attempt.insertId;
  }finally{await connection.end();}
}
