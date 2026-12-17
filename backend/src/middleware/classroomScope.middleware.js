const db = require("../db");

// Classroom routes need resource-based authorization. Never use a caller-supplied
// organization to authorize a classroom that already belongs to another one.
module.exports = (allowRoles = []) => async (req, res, next) => {
  try {
    const userId = req.user?.user_id;
    if (!userId) return res.status(401).json({ error: "User not authenticated" });
    const [[user]] = await db.query("SELECT code FROM `user` WHERE user_id = ?", [userId]);
    const [roles] = await db.query(
      "SELECT role_in_org, organization_id FROM organization_manager WHERE user_id = ?", [userId],
    );
    if (["ADMIN", "SUPER_ADMIN"].includes(user?.code) || roles.some(r => r.role_in_org === "SUPER_ADMIN")) {
      req.orgRole = "SUPER_ADMIN";
      return next();
    }

    const body = req.body || {};
    const classroomId = req.params.classroomId;
    let classroom;
    if (classroomId) {
      if (!/^\d+$/.test(classroomId)) return res.status(400).json({ error: "Invalid classroom ID" });
      [[classroom]] = await db.query(
        "SELECT organization_id FROM class_room WHERE class_room_id = ?", [classroomId],
      );
      if (!classroom) return res.status(404).json({ error: "Classroom not found" });
    }
    const orgId = classroom ? classroom.organization_id : body.organizationId;
    if (!orgId) return res.status(400).json({ error: "Organization ID is required" });

    const managedRole = async target => {
      const visited = new Set();
      let current = Number(target);
      while (current > 0 && !visited.has(current) && visited.size < 32) {
        visited.add(current);
        const role = roles.find(r => Number(r.organization_id) === current &&
          ["CENTER_ADMIN", "SCHOOL_ADMIN"].includes(r.role_in_org) && allowRoles.includes(r.role_in_org));
        if (role) return role.role_in_org;
        const [[org]] = await db.query("SELECT parent_id FROM organization WHERE organization_id = ?", [current]);
        current = Number(org?.parent_id);
      }
      return null;
    };
    const deny = () => res.status(403).json({ error: "Access denied for this classroom or organization" });
    const manager = await managedRole(orgId);
    if (manager) {
      // Moving a classroom requires management rights in BOTH organizations.
      if (classroom && body.organizationId !== undefined && Number(body.organizationId) !== Number(orgId) &&
          !(await managedRole(body.organizationId))) return deny();
      req.orgRole = manager;
      req.organization_id = orgId;
      return next();
    }

    if (!allowRoles.includes("TEACHER")) return deny();
    if (classroom) {
      // class_teacher is authoritative; legacy teacher_id values may contain a
      // relationship ID instead of a user ID. Numeric collisions grant no access.
      const [[assignment]] = await db.query(
        "SELECT user_id FROM class_teacher WHERE class_room_id = ? AND user_id = ? LIMIT 1", [classroomId, userId],
      );
      if (!assignment || !(user?.code === "TEACHER" || roles.some(r => r.role_in_org === "TEACHER"))) return deny();
      if (body.organizationId !== undefined && Number(body.organizationId) !== Number(orgId)) return deny();
    } else if (!roles.some(r => Number(r.organization_id) === Number(orgId) && r.role_in_org === "TEACHER")) {
      return deny();
    }
    // A teacher cannot assign a class to another teacher through self-service.
    if (body.teacherId !== undefined && Number(body.teacherId) !== Number(userId)) return deny();
    if (!classroom) req.body.teacherId = userId;
    req.orgRole = "TEACHER";
    req.organization_id = orgId;
    return next();
  } catch (error) {
    console.error("Error authorizing classroom:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
};
