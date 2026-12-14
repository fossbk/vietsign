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
const { createUploadProxyRouter } = require("./routes/uploadProxy.routes");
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
app.use(createUploadProxyRouter({ minioClient, bucketName }));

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
