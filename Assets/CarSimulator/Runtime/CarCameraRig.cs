using Unity.Cinemachine;
using UnityEngine;

namespace CarSimulator
{
    [DefaultExecutionOrder(-20)]
    public sealed class CarCameraRig : MonoBehaviour
    {
        public PlayerCar player;
        public Transform trackingTarget;
        public CinemachineCamera virtualCamera;
        public CinemachineFollow follow;
        public Vector3[] offsets = { new Vector3(0, 4.5f, -6.2f), new Vector3(0, 7.2f, -9), new Vector3(0, 2.1f, -3.8f) };
        [Min(0.1f)] public float turnDamping = 4.5f;
        public LayerMask obstacleLayers = 1;
        int view;

        public void Cycle() => view = (view + 1) % offsets.Length;

        void LateUpdate()
        {
            var position = player.transform.position;
            var direction = Vector3.ProjectOnPlane(player.transform.forward, Vector3.up);
            if (direction.sqrMagnitude > 0.1f)
            {
                var rotation = Quaternion.LookRotation(direction);
                if ((position - trackingTarget.position).sqrMagnitude > 40)
                {
                    virtualCamera.OnTargetObjectWarped(trackingTarget, position - trackingTarget.position);
                    trackingTarget.rotation = rotation;
                    virtualCamera.PreviousStateIsValid = false;
                }
                else
                    trackingTarget.rotation = Quaternion.Slerp(trackingTarget.rotation, rotation, 1 - Mathf.Exp(-turnDamping * Time.unscaledDeltaTime));
            }
            trackingTarget.position = position;
            var offset = offsets[view];
            var ray = trackingTarget.rotation * offset;
            if (Physics.SphereCast(position, .22f, ray.normalized, out var hit, ray.magnitude, obstacleLayers, QueryTriggerInteraction.Ignore))
                offset *= Mathf.Clamp((hit.distance - .16f) / ray.magnitude, .2f, 1);
            follow.FollowOffset = Vector3.Lerp(follow.FollowOffset, offset, Mathf.Clamp01(12 * Time.unscaledDeltaTime));
        }
    }
}
