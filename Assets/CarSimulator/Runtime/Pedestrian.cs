using UnityEngine;

namespace CarSimulator
{
    [RequireComponent(typeof(Rigidbody), typeof(CapsuleCollider))]
    public sealed class Pedestrian : MonoBehaviour
    {
        public PedestrianPath path;
        [Min(.2f)] public float walkSpeed = 1.35f;
        [Min(0)] public float startingDistance;
        public bool reverse;
        [SerializeField] Rigidbody[] limbs;
        [Min(1)] public float recoverySeconds = 3.8f;

        static readonly int[] Parents = { -1, 0, 0, 2, 0, 4, 0, 6, 0, 8 };
        Rigidbody mover;
        CapsuleCollider uprightCollider;
        Collider[] limbColliders;
        Collider impactHull;
        Vector3[] bindPositions, bindAnchors, posedPositions;
        Quaternion[] posedRotations;
        float distance, stride, knockedDownUntil;
        Vector3 walkingVelocity;

        public bool IsRagdoll { get; private set; }

        void Awake()
        {
            mover = GetComponent<Rigidbody>();
            uprightCollider = GetComponent<CapsuleCollider>();
            limbColliders = new Collider[limbs.Length];
            bindPositions = new Vector3[limbs.Length];
            bindAnchors = new Vector3[limbs.Length];
            posedPositions = new Vector3[limbs.Length];
            posedRotations = new Quaternion[limbs.Length];
            for (int i = 0; i < limbs.Length; i++)
            {
                var limb = limbs[i];
                limbColliders[i] = limb.GetComponent<Collider>();
                bindPositions[i] = limb.transform.localPosition;
                bindAnchors[i] = i == 0 ? bindPositions[i] : bindPositions[i] + limb.GetComponent<ConfigurableJoint>().anchor;
            }
            ResetWalker();
        }

        void FixedUpdate()
        {
            if (IsRagdoll)
            {
                var game = GameController.Instance;
                if (Time.time >= knockedDownUntil &&
                    (!game || (game.player.transform.position - mover.position).sqrMagnitude > 3.1f * 3.1f))
                    ResumeWalking();
                return;
            }

            if (!path || path.Length < .1f) return;
            float dt = Time.fixedDeltaTime;
            var next = path.Sample(distance += walkSpeed * dt, reverse, out var forward);
            walkingVelocity = (next - mover.position) / dt;
            mover.MovePosition(next);
            mover.MoveRotation(Quaternion.RotateTowards(mover.rotation, Quaternion.LookRotation(forward), 390 * dt));
            stride += walkSpeed * dt * 8.8f;
            Pose(true);
        }

        void Pose(bool walking)
        {
            float step = walking ? Mathf.Sin(stride) : 0;
            float bob = walking ? .022f * Mathf.Cos(stride * 2) : 0;
            for (int i = 0; i < limbs.Length; i++)
            {
                float swing = i switch
                {
                    2 => step * 24, 3 => Mathf.Max(0, step) * 12,
                    4 => -step * 24, 5 => Mathf.Max(0, -step) * 12,
                    6 => -step * 24, 7 => Mathf.Max(0, step) * 30,
                    8 => step * 24, 9 => Mathf.Max(0, -step) * 30,
                    _ => 0
                };
                int parent = Parents[i];
                var motion = Quaternion.Euler(swing, 0, i == 0 ? step * 2.3f : 0);
                if (parent < 0)
                {
                    posedPositions[i] = bindPositions[i] + Vector3.up * bob;
                    posedRotations[i] = motion;
                }
                else
                {
                    var parentPose = posedRotations[parent];
                    posedRotations[i] = parentPose * motion;
                    posedPositions[i] = posedPositions[parent] + parentPose * (bindAnchors[i] - bindPositions[parent])
                        + posedRotations[i] * (bindPositions[i] - bindAnchors[i]);
                }
                limbs[i].transform.SetLocalPositionAndRotation(posedPositions[i], posedRotations[i]);
            }
        }

        void OnCollisionEnter(Collision collision)
        {
            if (!collision.rigidbody || !collision.rigidbody.TryGetComponent<PlayerCar>(out var player)) return;
            TryVehicleImpact(player, VehicleImpact.NormalTowards(collision, transform.position, player.transform.position));
        }

        internal bool TryVehicleImpact(PlayerCar player, Vector3 normal)
        {
            if (IsRagdoll || !player.CanDrive ||
                !VehicleImpact.TryMeasure(player.IncomingVelocity - walkingVelocity, normal, out float speed, out var direction) ||
                speed < 2.5f) return false;

            IsRagdoll = true;
            uprightCollider.enabled = false;
            impactHull = player.GetComponent<BoxCollider>();
            knockedDownUntil = Time.time + recoverySeconds;
            Vector3 velocity = walkingVelocity * .35f + direction * Mathf.Clamp(speed * .57f, 1.5f, 10.5f)
                + Vector3.up * Mathf.Clamp(speed * .21f, 1.0f, 4.3f);
            foreach (var col in limbColliders) col.enabled = true;
            for (int i = 0; i < limbs.Length; i++)
            {
                var collider = limbColliders[i];
                if (impactHull) Physics.IgnoreCollision(collider, impactHull);
                for (int j = 0; j < i; j++) Physics.IgnoreCollision(collider, limbColliders[j]);
                var limb = limbs[i];
                limb.position = mover.position + mover.rotation * posedPositions[i];
                limb.rotation = mover.rotation * posedRotations[i];
                limb.isKinematic = false;
                limb.interpolation = RigidbodyInterpolation.Interpolate;
                limb.maxLinearVelocity = 15;
                limb.collisionDetectionMode = CollisionDetectionMode.ContinuousSpeculative;
                limb.linearVelocity = velocity;
                limb.angularVelocity = Vector3.Cross(Vector3.up, direction) * Mathf.Clamp(speed * .25f, 1.4f, 4.2f);
            }
            EngineAudio.PlayImpact(mover.position, speed * .46f);
            return true;
        }

        public void ResetWalker()
        {
            if (!mover) return;
            distance = startingDistance;
            ResumeWalking();
        }

        void ResumeWalking()
        {
            foreach (var limb in limbs)
            {
                limb.collisionDetectionMode = CollisionDetectionMode.Discrete;
                limb.interpolation = RigidbodyInterpolation.None;
                limb.isKinematic = true;
            }
            foreach (var col in limbColliders)
            {
                if (impactHull && col.enabled) Physics.IgnoreCollision(col, impactHull, false);
                col.enabled = false;
            }
            impactHull = null;

            if (path && path.Length >= .1f)
            {
                var point = path.Sample(distance, reverse, out var forward);
                mover.position = point;
                mover.rotation = Quaternion.LookRotation(forward);
                transform.SetPositionAndRotation(mover.position, mover.rotation);
            }
            walkingVelocity = Vector3.zero;
            knockedDownUntil = 0;
            IsRagdoll = false;
            uprightCollider.enabled = true;
            Pose(false);
        }
    }
}
