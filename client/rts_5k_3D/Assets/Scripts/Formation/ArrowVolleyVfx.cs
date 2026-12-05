using UnityEngine;

public class ArrowVolleyVfx : MonoBehaviour
{
    private ParticleSystem system;
    private Material particleMaterial;
    private Material trailMaterial;
    private float gravityScale = 1f;

    public static ArrowVolleyVfx Create(Transform parent, ParticleSystem authoredPrefab, Color color, float length, float width, float smokeSeconds)
    {
        GameObject holder = new GameObject("ArrowVolley");
        holder.transform.SetParent(parent, false);
        ArrowVolleyVfx vfx = holder.AddComponent<ArrowVolleyVfx>();
        if (authoredPrefab != null)
        {
            vfx.system = Instantiate(authoredPrefab, holder.transform);
            vfx.gravityScale = vfx.system.main.gravityModifier.constant;
        }
        else
        {
            vfx.BuildDefault(color, length, width, smokeSeconds);
        }
        return vfx;
    }

    private void BuildDefault(Color color, float length, float width, float smokeSeconds)
    {
        system = gameObject.AddComponent<ParticleSystem>();
        ParticleSystemRenderer particleRenderer = GetComponent<ParticleSystemRenderer>();

        ParticleSystem.MainModule main = system.main;
        main.loop = false;
        main.playOnAwake = false;
        main.simulationSpace = ParticleSystemSimulationSpace.World;
        main.gravityModifier = gravityScale;
        main.startSize = width;
        main.startColor = color;
        main.maxParticles = 512;
        main.stopAction = ParticleSystemStopAction.None;

        ParticleSystem.EmissionModule emission = system.emission;
        emission.enabled = false;

        ParticleSystem.ShapeModule shape = system.shape;
        shape.enabled = false;

        ParticleSystem.TrailModule trails = system.trails;
        trails.enabled = true;
        trails.mode = ParticleSystemTrailMode.PerParticle;
        trails.ratio = 1f;
        trails.lifetime = new ParticleSystem.MinMaxCurve(smokeSeconds);
        trails.inheritParticleColor = false;
        trails.dieWithParticles = true;
        trails.minVertexDistance = 0.05f;
        trails.widthOverTrail = new ParticleSystem.MinMaxCurve(1f, AnimationCurve.Linear(0f, 1f, 1f, 0f));
        Gradient smoke = new Gradient();
        smoke.SetKeys(
            new[] { new GradientColorKey(new Color(0.25f, 0.25f, 0.25f), 0f), new GradientColorKey(new Color(0.4f, 0.4f, 0.4f), 1f) },
            new[] { new GradientAlphaKey(color.a * 0.6f, 0f), new GradientAlphaKey(0f, 1f) });
        trails.colorOverTrail = new ParticleSystem.MinMaxGradient(smoke);

        Shader shader = Shader.Find("Sprites/Default") ?? Shader.Find("Universal Render Pipeline/Particles/Unlit");
        particleMaterial = new Material(shader);
        trailMaterial = new Material(shader);
        particleRenderer.material = particleMaterial;
        particleRenderer.trailMaterial = trailMaterial;
        particleRenderer.renderMode = ParticleSystemRenderMode.Stretch;
        particleRenderer.lengthScale = Mathf.Max(1f, length / Mathf.Max(width, 0.001f));
        particleRenderer.velocityScale = 0f;
        particleRenderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
        particleRenderer.receiveShadows = false;
        particleRenderer.sortingFudge = -10f;
    }

    public void Fire(Vector3 from, Vector3 to, float flightSeconds)
    {
        if (system == null) return;
        float seconds = Mathf.Max(0.05f, flightSeconds);
        Vector3 gravity = Physics.gravity * gravityScale;
        Vector3 velocity = (to - from - 0.5f * gravity * seconds * seconds) / seconds;

        ParticleSystem.EmitParams emit = new ParticleSystem.EmitParams
        {
            position = from,
            velocity = velocity,
            startLifetime = seconds,
            applyShapeToPosition = false,
        };
        system.Emit(emit, 1);
        if (!system.isPlaying) system.Play();
    }

    private void OnDestroy()
    {
        if (particleMaterial != null) Destroy(particleMaterial);
        if (trailMaterial != null) Destroy(trailMaterial);
    }
}
