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

const MANAGED_POLICY_SIDS = new Set([
  "PublicRead",
  "CurriculumPracticePrivate",
  "ExamPracticePrivate",
]);

function matchesSingleValue(field, expected) {
  return field === expected || (Array.isArray(field) && field.length === 1 && field[0] === expected);
}

function isLegacyPublicReadAllow(statement, bucket) {
  if (!statement || statement.Effect !== "Allow" || statement.Condition) {
    return false;
  }
  const principal = statement.Principal;
  const isWildcardPrincipal =
    principal === "*" || (principal && matchesSingleValue(principal.AWS, "*"));
  return (
    Boolean(isWildcardPrincipal) &&
    matchesSingleValue(statement.Action, "s3:GetObject") &&
    matchesSingleValue(statement.Resource, `arn:aws:s3:::${bucket}/*`)
  );
}

// Ensure buckets and policies exist idempotently
const initMinio = async ({
  client = minioClient,
  bucket = bucketName,
  practiceBucket = practiceBucketName,
} = {}) => {
  try {
    const exists = await client.bucketExists(bucket);
    if (!exists) {
      await client.makeBucket(bucket, "us-east-1");
      console.log(`Bucket "${bucket}" created successfully.`);
    } else {
      console.log(`Bucket "${bucket}" already exists.`);
    }
    if (!(await client.bucketExists(practiceBucket))) {
      await client.makeBucket(practiceBucket, "us-east-1");
    }
    await client.setBucketPolicy(practiceBucket, "");

    // Ensure public read on vietsign while denying anonymous reads of private student/exam prefixes.
    const current = await client.getBucketPolicy(bucket).catch((e) => {
      if (e.code === "NoSuchBucketPolicy") {
        return '{"Version":"2012-10-17","Statement":[]}';
      }
      throw e;
    });
    const policy = current ? JSON.parse(current) : { Version: "2012-10-17", Statement: [] };
    policy.Version = policy.Version || "2012-10-17";
    const preserved = (policy.Statement || []).filter(
      (s) => !MANAGED_POLICY_SIDS.has(s.Sid) && !isLegacyPublicReadAllow(s, bucket),
    );
    policy.Statement = [
      ...preserved,
      {
        Sid: "PublicRead",
        Effect: "Allow",
        Principal: { AWS: ["*"] },
        Action: ["s3:GetObject"],
        Resource: [`arn:aws:s3:::${bucket}/*`],
      },
      {
        Sid: "CurriculumPracticePrivate",
        Effect: "Deny",
        Principal: { AWS: ["*"] },
        Action: ["s3:GetObject"],
        Resource: [`arn:aws:s3:::${bucket}/curriculum-practice/*`],
      },
      {
        Sid: "ExamPracticePrivate",
        Effect: "Deny",
        Principal: { AWS: ["*"] },
        Action: ["s3:GetObject"],
        Resource: [`arn:aws:s3:::${bucket}/exam-practice/*`],
      },
    ];
    await client.setBucketPolicy(bucket, JSON.stringify(policy));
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
