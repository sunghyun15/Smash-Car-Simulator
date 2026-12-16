using UnityEngine;

namespace CarSimulator
{
    internal static class VehicleImpact
    {
        public static Vector3 NormalTowards(Collision collision, Vector3 target, Vector3 other)
        {
            var offset = other - target;
            var normal = collision.contactCount > 0 ? collision.GetContact(0).normal : offset.normalized;
            return Vector3.Dot(normal, offset) < 0 ? -normal : normal;
        }

        public static bool TryMeasure(Vector3 velocity, Vector3 normal, out float speed, out Vector3 direction)
        {
            var flat = Vector3.ProjectOnPlane(velocity, Vector3.up);
            direction = flat.normalized;
            float closing = -Vector3.Dot(flat, Vector3.ProjectOnPlane(normal, Vector3.up).normalized);
            if (closing <= .05f)
            {
                speed = 0;
                return false;
            }
            float sidewaysSquared = Mathf.Max(0, flat.sqrMagnitude - closing * closing);
            speed = Mathf.Sqrt(closing * closing + .4225f * sidewaysSquared);
            return true;
        }
    }
}
