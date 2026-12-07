function requireApprovedCreator(database) {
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
      if (creator.status !== 'approved') {
        const messages = {
          pending: 'Your creator application is awaiting administrator approval. Workspace access will be available once it is approved.',
          rejected: 'Your creator application was not approved. Review the decision and submit an updated application if resubmission is available.',
          suspended: 'Your creator account is suspended. Contact platform support for assistance.',
        };
        return res.status(403).json({
          success: false,
          code: 'CREATOR_APPROVAL_REQUIRED',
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

module.exports = { requireApprovedCreator };
