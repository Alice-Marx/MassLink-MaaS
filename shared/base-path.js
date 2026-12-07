export function basePath(value = '/') {
  const path = value.trim().replace(/\/+$/, '');
  if (path && !/^(\/[A-Za-z0-9_-]+)+$/.test(path)) {
    throw new Error('MASSLINK_BASE_PATH must be an absolute URL path such as /MassLinkMaaS');
  }
  return path + '/';
}
