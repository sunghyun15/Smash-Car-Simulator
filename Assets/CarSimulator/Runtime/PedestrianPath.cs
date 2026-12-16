using UnityEngine;

namespace CarSimulator
{
    public sealed class PedestrianPath : MonoBehaviour
    {
        public Vector3[] waypoints;
        public bool loop;
        float[] arcLengths;
        public float Length
        {
            get
            {
                if (arcLengths == null) CacheLengths();
                return arcLengths[arcLengths.Length - 1];
            }
        }

        void CacheLengths()
        {
            int nodes = waypoints?.Length ?? 0;
            arcLengths = new float[Mathf.Max(1, loop && nodes > 1 ? nodes + 1 : nodes)];
            for (int i = 1; i < arcLengths.Length; i++)
                arcLengths[i] = arcLengths[i - 1] + Vector3.Distance(waypoints[i - 1], waypoints[i % nodes]);
        }

        public Vector3 Sample(float distance, bool reverse, out Vector3 forward)
        {
            float length = Length;
            if (length < .1f)
            {
                forward = transform.forward;
                return transform.position;
            }
            float signed = reverse ? length - distance : distance;
            float at = loop ? Mathf.Repeat(signed, length) : Mathf.PingPong(signed, length);
            bool backward = loop ? reverse : (Mathf.Repeat(signed, length * 2) > length) != reverse;
            int next = System.Array.BinarySearch(arcLengths, at);
            next = next < 0 ? ~next : next;
            next = Mathf.Clamp(next, 1, arcLengths.Length - 1);
            var a = waypoints[next - 1];
            var b = waypoints[next % waypoints.Length];
            forward = transform.TransformDirection(b - a);
            forward.y = 0;
            forward = forward.sqrMagnitude > .001f ? forward.normalized * (backward ? -1 : 1) : transform.forward;
            float t = Mathf.InverseLerp(arcLengths[next - 1], arcLengths[next], at);
            return transform.TransformPoint(Vector3.Lerp(a, b, t));
        }
    }
}
