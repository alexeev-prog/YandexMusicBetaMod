// https://gist.github.com/0xdevalias/8c621c5d09d780b1d321bfdb86d67cdd#react-internals
// Поиск свойств в дереве react dom. Нужно для стабильного получения состояния плеера и прочих компонентов.

function findFiberNode(element) {
  if (!element) return null;
  const key = Object.keys(element).find(
    (name) => name.startsWith("__reactFiber$") || name.startsWith("__reactInternalInstance$"),
  );
  return key ? element[key] : null;
}

function getRootFiber(fiber) {
  let current = fiber;
  let guard = 0;
  while (current?.return && guard < 10_000) {
    current = current.return;
    guard++;
  }
  return current || null;
}

function traverseFiber(fiber, isFoundCallback, depth = 0) {
  if (!fiber || depth > 2_000) return null;

  const result = isFoundCallback(fiber, depth);
  if (result !== null && result !== undefined) return result;

  const childResult = traverseFiber(fiber.child, isFoundCallback, depth + 1);
  if (childResult !== null && childResult !== undefined) return childResult;

  const siblingResult = traverseFiber(fiber.sibling, isFoundCallback, depth);
  if (siblingResult !== null && siblingResult !== undefined) return siblingResult;

  return null;
}

export function searchProperty(element, property) {
  if (!element) return null;

  try {
    const fiberNode = findFiberNode(element);
    if (!fiberNode) return null;

    const rootFiber = getRootFiber(fiberNode);
    if (!rootFiber) return null;

    return traverseFiber(rootFiber, (fiber) => {
      const props = fiber.memoizedProps;
      if (props && typeof props === "object" && Object.prototype.hasOwnProperty.call(props, property)) {
        return props;
      }
      return null;
    });
  } catch (error) {
    console.warn("[react-fiber-search] searchProperty failed:", property, error);
    return null;
  }
}

export function searchFirstProperty(element, properties) {
  for (const property of properties) {
    const result = searchProperty(element, property);
    if (result) return result;
  }
  return null;
}

function findInFiberSubtree(fiber, property) {
  if (!fiber) return null;
  const props = fiber.memoizedProps;
  if (props && typeof props === "object" && Object.prototype.hasOwnProperty.call(props, property)) {
    return props;
  }

  let child = fiber.child;
  while (child) {
    const found = findInFiberSubtree(child, property);
    if (found) return found;
    child = child.sibling;
  }

  return null;
}

export function searchPropertyInSubtree(element, property) {
  if (!element) return null;

  try {
    const fiberNode = findFiberNode(element);
    if (!fiberNode) return null;
    return findInFiberSubtree(fiberNode, property);
  } catch (error) {
    console.warn("[react-fiber-search] searchPropertyInSubtree failed:", property, error);
    return null;
  }
}

export function searchFirstPropertyInSubtree(element, properties) {
  for (const property of properties) {
    const result = searchPropertyInSubtree(element, property);
    if (result) return result;
  }
  return null;
}
