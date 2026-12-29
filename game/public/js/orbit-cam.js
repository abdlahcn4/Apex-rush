import * as THREE from 'three';

/** Gesture limits shared by the drag handler and the camera rig. */
export const ORBIT_LIMITS = { pitchMin: -0.6, pitchMax: 0.9, zoomMin: 0.5, zoomMax: 2.8 };
/** Camera never dips below this height, however far the user tilts down. */
export const MIN_CAM_Y = 0.5;

const _axis = new THREE.Vector3();
const _upY = new THREE.Vector3(0, 1, 0);

export const clampOrbit = (o) => {
  o.pitch = Math.max(ORBIT_LIMITS.pitchMin, Math.min(ORBIT_LIMITS.pitchMax, o.pitch));
  o.zoom = Math.max(ORBIT_LIMITS.zoomMin, Math.min(ORBIT_LIMITS.zoomMax, o.zoom));
  return o;
};

/**
 * Rotates the car→camera offset by the free-look angles: yaw spins around the car
 * (full 360°, no clamp) and pitch tilts up/down around the camera's own right axis,
 * which keeps the distance to the car constant.
 */
export function orbitOffset(off, o) {
  if (o.yaw) off.applyAxisAngle(_upY, o.yaw);
  if (o.pitch) {
    _axis.crossVectors(_upY, off);
    if (_axis.lengthSq() > 1e-8) off.applyAxisAngle(_axis.normalize(), o.pitch);
  }
  if (o.zoom !== 1) off.multiplyScalar(o.zoom);
  return off;
}

/** First person: rotate the view direction instead of moving the camera. */
export function headTurn(dir, o) {
  if (o.yaw) dir.applyAxisAngle(_upY, o.yaw);
  if (o.pitch) {
    _axis.crossVectors(_upY, dir);
    if (_axis.lengthSq() > 1e-8) dir.applyAxisAngle(_axis.normalize(), o.pitch);
  }
  return dir;
}
