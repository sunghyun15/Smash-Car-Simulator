using UnityEngine;

namespace CarSimulator
{
    [RequireComponent(typeof(Rigidbody))]
    public sealed class TrafficVehicle : MonoBehaviour
    {
        public Transform routeRoot;
        public Vector3[] route;
        [Min(0.1f)] public float speed = 9;
        [Min(1)] public float turnDegreesPerSecond = 125;
        public int startWaypoint;
        public float rideHeight = .12f;
        [Header("차량 충돌")]
        [Min(0)] public float knockbackSpeedKmh = 28;
        [Min(0)] public float breakSpeedKmh = 70;
        [Min(.5f)] public float respawnDelay = 8;
        [Min(1)] public int maximumFragments = 12;
        public Transform visualRoot;
        public bool Broken { get; private set; }
        internal bool IsFollowingRoad => !Broken && recoverAt <= 0;
        internal float FrontOffset => hull ? Mathf.Max(0, hull.center.z + hull.size.z * .5f) : 1.4f;
        Rigidbody body;
        BoxCollider hull;
        Collider[] colliders;
        Renderer[] visibleRenderers;
        int waypoint;
        float recoverAt, nextImpact;
        Vector3 initialPosition, routeVelocity;
        Quaternion initialRotation;

        static readonly Vector3[] NoContacts = System.Array.Empty<Vector3>();
        [SerializeField] Collider bareTerrain;
        [SerializeField] Vector3[] tireContacts = NoContacts;
        readonly Vector3[] supports = new Vector3[4];

        void FitRoadPose(ref Vector3 position, ref Quaternion rotation, bool initializing = false)
        {
            if (!TryRoadSurface(position, out var ground, out var up, initializing)) return;
            position.y = ground + rideHeight;
            int count = tireContacts.Length;
            if (count != 2 && count != 4) return;

            var forward = Vector3.ProjectOnPlane(rotation * Vector3.forward, Vector3.up).normalized;
            var level = Quaternion.LookRotation(forward);
            for (int i = 0; i < count; i++)
            {
                var point = position + level * tireContacts[i];
                if (!TryRoadSurface(point, out float height, out _, initializing) || Mathf.Abs(height - ground) > 1.7f)
                    return;
                supports[i] = new Vector3(point.x, height, point.z);
            }

            var axle = count == 2 ? supports[0] - supports[1]
                : (supports[0] + supports[1] - supports[2] - supports[3]) * .5f;
            var across = count == 2 ? Vector3.Cross(up, axle)
                : (supports[1] + supports[3] - supports[0] - supports[2]) * .5f;
            up = Vector3.Cross(axle, across).normalized;
            if (up.y < .63f) return;
            rotation = Quaternion.LookRotation(Vector3.ProjectOnPlane(forward, up), up);

            float heightForTires = float.NegativeInfinity;
            for (int i = 0; i < count; i++)
                heightForTires = Mathf.Max(heightForTires, supports[i].y - (rotation * tireContacts[i]).y);
            position.y = heightForTires + .012f;
        }

        bool TryRoadSurface(Vector3 point, out float height, out Vector3 normal, bool initializing)
        {
            float start = initializing ? 23 : 2.6f;
            float distance = initializing ? 45 : 6.5f;
            if (Physics.Raycast(point + Vector3.up * start, Vector3.down, out var hit, distance, 1, QueryTriggerInteraction.Ignore))
            {
                // The imported asphalt is a thin visual layer over the terrain collider.
                height = hit.point.y + (hit.collider == bareTerrain ? .0735f : 0);
                normal = hit.normal;
                return true;
            }
            height = 0;
            normal = Vector3.up;
            return false;
        }

        void Awake()
        {
            body = GetComponent<Rigidbody>();
            hull = GetComponent<BoxCollider>();
            colliders = GetComponentsInChildren<Collider>();
            if (!visualRoot) visualRoot = transform.Find("Visual");
            visibleRenderers = GetComponentsInChildren<Renderer>();
            initialPosition = body.position;
            initialRotation = body.rotation;
            FitRoadPose(ref initialPosition, ref initialRotation, true);
            body.position = initialPosition;
            body.rotation = initialRotation;
            waypoint = startWaypoint;
        }

        void FixedUpdate()
        {
            if (recoverAt > 0)
            {
                if (Time.time >= recoverAt || body.position.y < -8) ResetVehicle();
                return;
            }
            if (route == null || route.Length < 2) return;
            var target = routeRoot ? routeRoot.TransformPoint(route[waypoint]) : route[waypoint];
            target.y = body.position.y;
            var delta = target - body.position;
            if (delta.sqrMagnitude < .85f)
            {
                routeVelocity = Vector3.zero;
                waypoint = (waypoint + 1) % route.Length;
                return;
            }
            float travel = speed * Time.fixedDeltaTime;
            float front = FrontOffset;
            travel = RoundaboutTraffic.LimitStep(this, body, delta.normalized, front, travel, Time.fixedDeltaTime);
            travel = JunctionSignals.LimitTrafficStep(body.position, delta.normalized, front, travel, Time.fixedDeltaTime);
            var next = Vector3.MoveTowards(body.position, target, travel);
            var currentHeading = Quaternion.LookRotation(Vector3.ProjectOnPlane(body.rotation * Vector3.forward, Vector3.up));
            var heading = Quaternion.RotateTowards(currentHeading, Quaternion.LookRotation(delta), turnDegreesPerSecond * Time.fixedDeltaTime);
            FitRoadPose(ref next, ref heading);
            routeVelocity = (next - body.position) / Time.fixedDeltaTime;
            body.MovePosition(next);
            body.MoveRotation(heading);
        }

        void OnCollisionEnter(Collision collision)
        {
            if (!collision.rigidbody || !collision.rigidbody.TryGetComponent<PlayerCar>(out var car)) return;
            var normal = VehicleImpact.NormalTowards(collision, transform.position, car.transform.position);
            TryVehicleImpact(car, normal);
        }

        public bool TryVehicleImpact(PlayerCar car, Vector3 normal)
        {
            if (!car.CanDrive || Broken || Time.time < nextImpact) return false;
            var velocity = body.isKinematic ? routeVelocity : body.linearVelocity;
            if (!VehicleImpact.TryMeasure(car.IncomingVelocity - velocity, normal, out float impact, out var direction)
                || impact * 3.6f < knockbackSpeedKmh) return false;
            nextImpact = Time.time + .6f;
            recoverAt = Time.time + respawnDelay;
            EngineAudio.PlayImpact(transform.position, impact);

            if (impact * 3.6f >= breakSpeedKmh)
            {
                Broken = true;
                DebrisPool.Emit(visualRoot ? visualRoot : transform, body.mass, maximumFragments, impact, direction);
                body.isKinematic = true;
                body.detectCollisions = false;
                foreach (var collider in colliders) collider.enabled = false;
                SetVisuals(false);
            }
            else
            {
                body.isKinematic = false;
                body.collisionDetectionMode = CollisionDetectionMode.ContinuousSpeculative;
                float massFactor = Mathf.Clamp(Mathf.Sqrt(car.body.mass / body.mass), .55f, 1.2f);
                float launch = Mathf.Clamp(impact * .49f * massFactor, 2, 16);
                body.linearVelocity = velocity * .35f + direction * launch + Vector3.up * Mathf.Clamp(launch * .31f, 1.1f, 4.5f);
                body.angularVelocity = Vector3.Cross(Vector3.up, direction) * Mathf.Min(launch * .26f, 4);
            }
            return true;
        }

        void SetVisuals(bool visible)
        {
            if (visualRoot) visualRoot.gameObject.SetActive(visible);
            else foreach (var renderer in visibleRenderers) renderer.enabled = visible;
        }

        public void ResetVehicle()
        {
            if (!body) return;
            bool wasBroken = Broken;
            Broken = false;
            recoverAt = nextImpact = 0;
            routeVelocity = Vector3.zero;
            body.isKinematic = true;
            body.detectCollisions = true;
            if (wasBroken)
            {
                foreach (var collider in colliders) collider.enabled = true;
                SetVisuals(true);
            }
            body.position = initialPosition;
            body.rotation = initialRotation;
            waypoint = startWaypoint;
        }
    }
}
