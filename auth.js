const rolePermissions = {
  admin: ["vendor:write", "source:write", "signal:review", "internal:write", "qbr:write", "audit:read"],
  procurement_head: ["vendor:write", "source:write", "signal:review", "internal:write", "qbr:write", "audit:read"],
  analyst: ["source:write", "signal:review", "internal:write", "audit:read"],
  viewer: ["audit:read"]
};

export function getRequestUser(req, db) {
  const requestedRole = req.headers["x-gsil-role"] || "procurement_head";
  const requestedEmail = req.headers["x-gsil-user"] || "procurement.head@amadeus.example";
  const user = db.users.find((item) => item.email === requestedEmail) || {
    id: "demo-user",
    name: "Demo Procurement Head",
    email: requestedEmail,
    role: requestedRole
  };
  return {
    ...user,
    role: requestedRole || user.role,
    permissions: rolePermissions[requestedRole] || rolePermissions.viewer
  };
}

export function requirePermission(user, permission) {
  if (!user.permissions?.includes(permission)) {
    const error = new Error(`Missing permission: ${permission}`);
    error.statusCode = 403;
    throw error;
  }
}
