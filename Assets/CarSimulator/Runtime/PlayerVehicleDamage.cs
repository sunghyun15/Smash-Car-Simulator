using UnityEngine;

namespace CarSimulator
{
    [RequireComponent(typeof(PlayerCar))]
    public sealed class PlayerVehicleDamage : MonoBehaviour
    {
        [Tooltip("단단한 벽에 부딪힐 때 차체가 분리되는 정면 충돌 속도입니다.")]
        [Min(45)] public float breakSpeedKmh = 106;
        [Min(.3f)] public float reassembleSeconds = 1.15f;
        [Min(2)] public int fragments = 12;
        public Transform visual;
        PlayerCar player;
        BoxCollider hull;
        Vector3 safePosition;
        Quaternion safeRotation;
        float nextSample, reassembleAt;
        public bool Wrecked { get; private set; }

        void Awake()
        {
            player = GetComponent<PlayerCar>();
            hull = GetComponent<BoxCollider>();
            safePosition = transform.position;
            safeRotation = transform.rotation;
            TrackSafePose();
        }

        void FixedUpdate()
        {
            if (!Wrecked)
            {
                if (player.Grounded && player.CanDrive && Time.time >= nextSample)
                {
                    TrackSafePose();
                    nextSample = Time.time + .2f;
                }
                return;
            }
            if (Time.time < reassembleAt) return;
            player.ReassembleAt(safePosition, safeRotation);
        }

        void TrackSafePose()
        {
            var rotation = Quaternion.Euler(0, transform.eulerAngles.y, 0);
            var position = transform.position + Vector3.up * .22f;
            const int solid = ~((1 << 8) | (1 << 10));
            if (Physics.CheckBox(position + rotation * hull.center, hull.size * .53f, rotation, solid, QueryTriggerInteraction.Ignore)) return;
            safePosition = position;
            safeRotation = rotation;
        }

        void OnCollisionEnter(Collision collision)
        {
            if (!visual || !visual.gameObject.activeInHierarchy || !player.CanDrive || collision.contactCount == 0) return;
            if (collision.collider.GetComponentInParent<Pedestrian>()) return;
            var contact = collision.GetContact(0);
            if (Mathf.Abs(contact.normal.y) > .45f) return;
            var prop = collision.collider.GetComponentInParent<DestructibleProp>();
            if (prop && prop.definition && !prop.definition.indestructible && !prop.definition.building) return;
            if (collision.rigidbody && collision.rigidbody.TryGetComponent<TrafficVehicle>(out var traffic) && traffic.Broken) return;
            var velocity = player.IncomingVelocity - (collision.rigidbody && !collision.rigidbody.isKinematic ? collision.rigidbody.linearVelocity : Vector3.zero);
            float impact = -Vector3.Dot(velocity, contact.normal);
            if (impact * 3.6f < breakSpeedKmh) return;

            Wrecked = true;
            reassembleAt = Time.time + reassembleSeconds;
            DebrisPool.Emit(visual, player.body.mass, fragments, impact, Vector3.ProjectOnPlane(velocity, Vector3.up).normalized);
            visual.gameObject.SetActive(false);
            hull.enabled = false;
            player.body.linearVelocity *= .16f;
            player.body.angularVelocity = Vector3.zero;
        }

        public void ResetDamage(Vector3 position, Quaternion rotation)
        {
            safePosition = position;
            safeRotation = rotation;
            if (!Wrecked) return;
            Wrecked = false;
            hull.enabled = true;
            if (visual) visual.gameObject.SetActive(true);
        }
    }
}
