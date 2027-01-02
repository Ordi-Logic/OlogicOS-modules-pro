// Modules de bases de données référencés par un modèle : sert aux contrôles d'accès (routes et MCP).
export const databaseModulesOf = (template) => [...new Set((template?.sections ?? []).filter((s) => s.type === 'database_query_report').map((s) => s.config.source.moduleId))];

/**
 * Une archive reprend les données de `instanceIds` : le lecteur doit toutes les voir, sauf s'il en est l'auteur.
 * `visible` = null : aucune restriction (admin, système). Archive antérieure sans liste : inchangée.
 */
export const canReadInstances = (archive, userId, visible) => visible === null || (!!userId && archive.ownerId === userId)
  || (archive.instanceIds ?? []).every((id) => visible.has(id));
