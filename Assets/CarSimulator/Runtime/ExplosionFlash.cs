using UnityEngine;

namespace CarSimulator
{
    public sealed class ExplosionFlash : MonoBehaviour
    {
        Light flash;
        float initialPower, life;

        void Awake() => flash = GetComponent<Light>();

        void Start() => initialPower = flash.intensity;

        void Update()
        {
            life += Time.deltaTime;
            flash.intensity = initialPower * Mathf.Pow(1 - Mathf.Clamp01(life / .32f), 3);
            if (life >= .32f) Destroy(gameObject);
        }
    }
}
