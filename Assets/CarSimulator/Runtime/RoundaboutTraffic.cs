using UnityEngine;

namespace CarSimulator
{
    public sealed class RoundaboutTraffic : MonoBehaviour
    {
        [Min(1)] public float outerRadius = 26.3f;
        [Min(1)] public float circulatingRadius = 21.1f;
        [Min(1)] public float speedMetersPerSecond = 6.7f;

        static RoundaboutTraffic active;

        void OnEnable() => active = this;

        void OnDisable()
        {
            if (active == this) active = null;
        }

        internal static float LimitStep(TrafficVehicle vehicle, Rigidbody body, Vector3 direction,
            float frontOffset, float step, float dt)
        {
            if (!active) return step;
            var center = active.transform.position;
            var position = body.position;
            position.y = center.y;
            var radial = position - center;
            float radius = radial.magnitude;
            float edge = active.outerRadius;
            if (radius > edge + 17 || radius < 1) return step;

            float speed = active.speedMetersPerSecond;
            float approachSpeed = Mathf.Sqrt(speed * speed + 8 * Mathf.Max(0, radius - edge - 3));
            step = Mathf.Min(step, approachSpeed * dt);
            var game = GameController.Instance;
            if (!game || game.traffic == null) return step;

            var outward = radial / radius;
            float closing = -Vector3.Dot(outward, direction);
            float entryGap = radius - edge - frontOffset * Mathf.Max(0, closing) - .35f;
            bool entering = closing > .43f && entryGap < 9 && entryGap >= -.16f;
            float entryAngle = Mathf.Atan2(radial.z, radial.x) * Mathf.Rad2Deg + 11;
            var right = Vector3.Cross(Vector3.up, direction);
            foreach (var other in game.traffic)
            {
                if (!other || other == vehicle || !other.gameObject.activeInHierarchy || !other.IsFollowingRoad)
                    continue;
                var gap = other.transform.position - body.position;
                if (Mathf.Abs(gap.y) > 3 || gap.sqrMagnitude > 35 * 35) continue;

                float ahead = Vector3.Dot(gap, direction);
                if (ahead > 0 && ahead < 9 && Mathf.Abs(Vector3.Dot(gap, right)) < 1.55f &&
                    Vector3.Dot(direction, other.transform.forward) > .35f)
                {
                    float room = Mathf.Max(0, ahead - frontOffset - other.FrontOffset - .8f);
                    step = Mathf.Min(step, room, Mathf.Sqrt(9 * room) * dt);
                }

                if (!entering) continue;
                var fromCenter = radial + new Vector3(gap.x, 0, gap.z);
                float trafficRadius = fromCenter.magnitude;
                if (Mathf.Abs(trafficRadius - active.circulatingRadius) > 3.2f) continue;

                var tangent = Vector3.Cross(fromCenter / trafficRadius, Vector3.up);
                if (Vector3.Dot(tangent, other.transform.forward) < .52f) continue;
                float angle = Mathf.Atan2(fromCenter.z, fromCenter.x) * Mathf.Rad2Deg;
                float remaining = Mathf.DeltaAngle(angle, entryAngle);
                if (remaining < -6 || remaining > 33) continue;
                float available = Mathf.Max(0, entryGap) / closing;
                step = Mathf.Min(step, available, Mathf.Sqrt(9 * available) * dt);
            }
            return step;
        }
    }
}
