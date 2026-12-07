function requireCreatorWorkspaceAccess(database) {
  return async function approvedCreatorAccess(req, res, next) {
    try {
      const result = await database.query(
        `SELECT id, status FROM creator_profiles WHERE user_id = $1 LIMIT 1`,
        [req.user.id]
      );
      if (!result.rowCount) {
        return res.status(403).json({ success: false, code: 'CREATOR_APPLICATION_REQUIRED', message: 'Submit a creator application and wait for administrator approval before accessing the creator workspace.' });
      }
      const creator = result.rows[0];
      if (!['pending', 'approved'].includes(creator.status)) {
        const messages = {
          pending: 'Your creator application is awaiting administrator approval. You can prepare your products in the workspace, but publishing is locked until approval.',
          rejected: 'Your creator application was not approved. Review the decision and submit an updated application if resubmission is available.',
          suspended: 'Your creator account is suspended. Contact platform support for assistance.',
        };
        return res.status(403).json({
          success: false,
          code: 'CREATOR_ACCESS_RESTRICTED',
          creatorStatus: creator.status,
          message: messages[creator.status] || 'An approved creator account is required to access this resource.',
        });
      }
      req.creatorProfileId = creator.id;
      return next();
    } catch (error) {
      console.error('Approved creator access check failed:', error.message);
      return res.status(503).json({ success: false, message: 'Creator access could not be verified. Please try again.' });
    }
  };
}


function requireApprovedCreator(database) {
  return async function approvedOnly(req, res, next) {
    try {
      const result = await database.query('SELECT id, status FROM creator_profiles WHERE user_id = $1 LIMIT 1', [req.user.id]);
      if (!result.rowCount || result.rows[0].status !== 'approved') {
        return res.status(403).json({ success: false, code: 'CREATOR_APPROVAL_REQUIRED', creatorStatus: result.rows[0]?.status || null, message: 'Admin approval is required before publishing or withdrawing earnings.' });
      }
      req.creatorProfileId = result.rows[0].id;
      return next();
    } catch (error) {
      console.error('Approved creator verification failed:', error.message);
      return res.status(503).json({ success: false, message: 'Creator approval could not be verified.' });
    }
  };
}

module.exports = { requireCreatorWorkspaceAccess, requireApprovedCreator };
