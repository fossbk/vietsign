const policy = require('./policy.cjs');
module.exports = async ({github, context, core}) => {
  const params = {...context.repo}, runId = policy.id(process.env.CI_RUN_ID), expectedSha = policy.sha(process.env.EXPECTED_SHA);
  const {data: workflow} = await github.rest.actions.getWorkflow({...params, workflow_id: 'ci-cd.yml'});
  const {data: run} = await github.rest.actions.getWorkflowRun({...params, run_id: runId});
  const jobs = await github.paginate(github.rest.actions.listJobsForWorkflowRunAttempt, {...params, run_id: runId, attempt_number: run.run_attempt, per_page: 100});
  const artifacts = await github.paginate(github.rest.actions.listWorkflowRunArtifacts, {...params, run_id: runId, per_page: 100});
  const result = policy.candidate({run, workflow, jobs, artifacts, repository: `${params.owner}/${params.repo}`, expectedSha});
  core.setOutput('artifact_id', result.artifactId);
  core.setOutput('artifact_digest', result.artifactDigest);
  core.setOutput('run_attempt', result.runAttempt);
  core.info(`Verified successful main CI ${runId}, attempt ${result.runAttempt}, commit ${expectedSha}.`);
};
