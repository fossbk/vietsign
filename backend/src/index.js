require("dotenv").config();
const express = require("express");
const cors = require("cors");
const authRoutes = require("./routes/auth.routes");
const userRoutes = require("./routes/user.routes");
const organizationRoutes = require("./routes/organization.routes");
const organizationManagerRoutes = require("./routes/organizationManager.routes");
const teachingManagementRoutes = require("./features/teaching-management");
const learnRoutes = require("./features/learn");
const curriculumRoutes = require("./features/curriculum");
const { startCurriculumAiWorker } = require("./features/curriculum/services/curriculumAiQueue.service");
const aiPracticeRoutes = require("./features/ai-practice/routes/aiPractice.routes");
const { authRequired } = require("./middleware/auth.middleware");
const { specs, swaggerUi } = require("./swagger/index");
const { initMinio, minioClient, bucketName } = require("./utils/minio");

const app = express();

// CORS - cho phép FE từ mọi domain gọi API
app.use(cors());

app.use(require('./middleware/jsonBody.middleware').createJsonBodyMiddleware(authRequired));
app.use(express.urlencoded({ extended: true }));

// Swagger Documentation
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(specs));

const uploadRoutes = require("./routes/upload.routes");
app.use("/auth", authRoutes);
app.use("/users", userRoutes);
app.use("/user", userRoutes);
app.use("/organizations", organizationRoutes);
app.use("/organization-managers", organizationManagerRoutes);
app.use("/teaching-management", teachingManagementRoutes);
app.use("/learn", learnRoutes);
app.use("/curriculum", curriculumRoutes);
app.use("/ai-practice", aiPracticeRoutes);
app.use("/upload", uploadRoutes);
const path = require("path");
const fs = require("fs");

const streamUploadedObject = async (req, res, objectKey) => {
  try { await require('./features/curriculum/services/curriculumVideo.service').guardLegacy(req,res,objectKey); await require('./features/teaching-management/services/practiceMedia.service').guardLegacy(req,res,objectKey); }
  catch(e) { return res.status(e.status || 403).json({message:e.message}); }
  if(res.headersSent) return;
  const localPath = path.join(__dirname, "../uploads", objectKey);

  // Try local first (existing files)
  if (fs.existsSync(localPath)) {
    const root = fs.realpathSync(path.join(__dirname, '../uploads'));
    const resolved = fs.realpathSync(localPath);
    const relative = path.relative(root, resolved);
    if (relative.startsWith('..') || path.isAbsolute(relative)) return res.sendStatus(403);
    try { await require('./features/curriculum/services/curriculumVideo.service').guardLegacy(req,res,relative.split(path.sep).join('/')); await require('./features/teaching-management/services/practiceMedia.service').guardLegacy(req,res,relative.split(path.sep).join('/')); }
    catch(e) { return res.status(e.status || 403).json({message:e.message}); }
    if(res.headersSent) return;
    return res.sendFile(resolved);
  }

  // Then try MinIO
  try {
    const stat = await minioClient.statObject(bucketName, objectKey);
    if (stat && stat.metaData && stat.metaData["content-type"]) {
      res.setHeader("Content-Type", stat.metaData["content-type"]);
    }

    const dataStream = await minioClient.getObject(bucketName, objectKey);
    dataStream.pipe(res);
  } catch (err) {
    if (err.code === "NoSuchKey" || err.code === "NotFound") {
      return res.status(404).send("File not found");
    }
    console.error("MinIO retrieval error:", err);
    return res.status(500).send("Error retrieving file");
  }
};

// Proxy /uploads/<objectKey> to MinIO or local files.
// Supports nested keys like /uploads/question/123-file.png.
app.get(/^\/uploads\/(.+)/, async (req, res) => {
  const objectKey = req.params[0];
  return streamUploadedObject(req, res, objectKey);
});

// Backward compatibility for legacy URLs saved as /upload/<bucket>/<objectKey>.
app.get(/^\/upload\/([^/]+)\/(.+)/, async (req, res) => {
  const reqBucket = req.params[0];
  const objectKey = req.params[1];

  if (reqBucket !== bucketName) {
    return res.status(404).send("Bucket not found");
  }

  return streamUploadedObject(req, res, objectKey);
});

// Backward compatibility for URLs like /<bucket>/<objectKey>
// (when MINIO_PUBLIC_URL was configured as backend domain).
app.get(new RegExp(`^/${bucketName}/(.+)`), async (req, res) => {
  const objectKey = req.params[0];
  return streamUploadedObject(req, res, objectKey);
});

//router login
app.get("/me", authRequired, (req, res) => {
  return res.json({
    message: "This is protected data.",
    user: req.user,
  });
});

const PORT = process.env.PORT || 3000;

async function startServer() {
  // Initialize MinIO
  await initMinio();
  try {
    const db = require("./db");
    console.log(
      `Connecting to DB: ${process.env.DB_HOST}:${process.env.DB_PORT}, Database: ${process.env.DB_NAME}`,
    );

    const [tables] = await db.query("SHOW TABLES");
    const tableList = tables.map((t) => Object.values(t)[0]);
    console.log("Available tables in database:", tableList);

    if (tableList.includes("user")) {
      const [rows] = await db.query("DESCRIBE `user`");
      console.log("Confirmed: 'user' table exists and is accessible.");
    } else {
      console.error(
        `CRITICAL ERROR: Table 'user' does not exist in the database '${process.env.DB_NAME}'!`,
      );
    }
  } catch (err) {
    console.error("DATABASE INITIALIZATION ERROR:", err);
  }

  if (process.env.CURRICULUM_AI_WORKER_ENABLED === 'true') startCurriculumAiWorker();
  if (process.env.PRACTICE_AI_WORKER_ENABLED !== 'false') require('./features/teaching-management/services/practiceAi.service').start();
  app.listen(PORT, () => console.log(`Server is running on port ${PORT}`));
}
startServer().catch(error => {
  console.error('Server startup failed:', error);
  process.exit(1);
});
