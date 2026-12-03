const Minio = require("minio");
require("dotenv").config();

const minioClient = new Minio.Client({
  endPoint: process.env.MINIO_ENDPOINT || "localhost",
  port: parseInt(process.env.MINIO_PORT || "9000"),
  useSSL: process.env.MINIO_USE_SSL === "true",
  accessKey: process.env.MINIO_ACCESS_KEY || "minioadmin",
  secretKey: process.env.MINIO_SECRET_KEY || "minioadmin",
  // Destroy stalled requests so failed uploads cannot finish after rollback cleanup.
  transport: {
    request(options, callback) {
      const transport = require(process.env.MINIO_USE_SSL === 'true' ? 'https' : 'http');
      const request = transport.request(options, response => {
        // minio-js otherwise retries HTTP 503 ten times with exponential delays while holding SQL locks.
        // Surface temporary failures to the upload transaction / durable retry worker immediately.
        if ([408,429,499,500,502,503,504,520].includes(response.statusCode)) {
          response.resume(); request.destroy(new Error('Storage is temporarily unavailable')); return;
        }
        callback(response);
      });
      const timer = setTimeout(() => request.destroy(new Error('Storage request timed out')), Number(process.env.MINIO_REQUEST_TIMEOUT_MS || 15000));
      request.once('close', () => clearTimeout(timer));
      return request;
    },
  },
});

const bucketName = process.env.MINIO_BUCKET_NAME || "vietsign";
const practiceBucketName = process.env.MINIO_PRACTICE_BUCKET_NAME || `${bucketName}-practice-private`;

// Ensure bucket exists
const initMinio = async () => {
  try {
    const exists = await minioClient.bucketExists(bucketName);
    if (!exists) {
      await minioClient.makeBucket(bucketName, "us-east-1");
      console.log(`Bucket "${bucketName}" created successfully.`);

      // Set public policy for the bucket so we can access files via URL
      const policy = {
        Version: "2012-10-17",
        Statement: [
          {
            Effect: "Allow",
            Principal: { AWS: ["*"] },
            Action: ["s3:GetObject"],
            Resource: [`arn:aws:s3:::${bucketName}/*`],
          },
        ],
      };
      await minioClient.setBucketPolicy(bucketName, JSON.stringify(policy));
      console.log(`Public policy set for bucket "${bucketName}".`);
    } else {
      console.log(`Bucket "${bucketName}" already exists.`);
    }
    if (!(await minioClient.bucketExists(practiceBucketName))) await minioClient.makeBucket(practiceBucketName, 'us-east-1');
    await minioClient.setBucketPolicy(practiceBucketName, '');
    // Preserve public sample policy; deny anonymous reads of historical student clips.
    const current = await minioClient.getBucketPolicy(bucketName).catch(e => {
      if (e.code === 'NoSuchBucketPolicy') return '{"Version":"2012-10-17","Statement":[]}';
      throw e;
    });
    const policy = JSON.parse(current);
    policy.Statement = (policy.Statement || []).filter(s => !['CurriculumPracticePrivate','ExamPracticePrivate'].includes(s.Sid));
    policy.Statement.push({Sid:'CurriculumPracticePrivate',Effect:'Deny',Principal:{AWS:['*']},Action:['s3:GetObject'],Resource:[`arn:aws:s3:::${bucketName}/curriculum-practice/*`]});
    policy.Statement.push({Sid:'ExamPracticePrivate',Effect:'Deny',Principal:{AWS:['*']},Action:['s3:GetObject'],Resource:[`arn:aws:s3:::${bucketName}/exam-practice/*`]});
    await minioClient.setBucketPolicy(bucketName, JSON.stringify(policy));
  } catch (error) {
    console.error("Error initializing MinIO:", error);
    throw error;
  }
};

module.exports = {
  minioClient,
  bucketName,
  practiceBucketName,
  initMinio,
};
