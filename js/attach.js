// Far details leave the scene instead of only being hidden: three.js walks every object it finds
// in the scene each frame, hidden ones included, and the city has thousands.
export function setAttached(parent, object, on) {
  if (on === (object.parent === parent)) return;
  if (on) parent.add(object);
  else parent.remove(object);
}
