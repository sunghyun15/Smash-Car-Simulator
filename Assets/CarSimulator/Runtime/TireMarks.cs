using UnityEngine;

namespace CarSimulator
{
    public sealed class TireMarks : MonoBehaviour
    {
        public PlayerCar player;
        public TrailRenderer[] rearMarks;
        [Range(0, 1)] public float slipThreshold = .29f;
        [Min(0)] public float minimumSpeedKmh = 13;

        void LateUpdate()
        {
            for (int i = 0; i < rearMarks.Length; i++)
            {
                var trail = rearMarks[i];
                var wheel = player.wheels[i + 2];
                if (!trail || !wheel) continue;
                var touching = Physics.Raycast(wheel.position + Vector3.up * .25f, Vector3.down, out var hit, .27f + player.tuning.wheelRadius + .07f, 1, QueryTriggerInteraction.Ignore);
                var skidding = !player.ControlsLocked && player.Grounded && player.SpeedKmh > minimumSpeedKmh && player.Slide > slipThreshold;
                if (touching) trail.transform.position = hit.point + hit.normal * .026f;
                trail.emitting = touching && skidding;
            }
        }
    }
}
