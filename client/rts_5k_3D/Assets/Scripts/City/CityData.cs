using System;
using System.Collections.Generic;
using UnityEngine;

[Serializable]
public class PlacedBuildingData
{
    public string BuildingId;
    public string ServerId;
    public int Level = 1;
    public float X;
    public float Z;
    public int RotationStep;
    public bool IsUpgrading;
    public string UpgradeStartedAt;
    public string UpgradeFinishesAt;

    public Vector3 WorldPosition => new Vector3(X, 0f, Z);
    public float RotationDegrees => RotationStep * 90f;
    public bool IsRotated90 => (RotationStep % 2) == 1;
}

[Serializable]
public class CityData
{
    public List<PlacedBuildingData> Buildings = new List<PlacedBuildingData>();
}

public enum PlacementFailure
{
    None,
    UnknownBuilding,
    OutOfBounds,
    OverlapsExisting,
}

public static class PlacementRules
{
    public delegate bool FootprintLookup(string buildingId, out Vector2 footprint, out float padding);

    public static Rect GetFootprintRect(Vector2 footprint, float padding, float x, float z, int rotationStep)
    {
        float width = footprint.x;
        float depth = footprint.y;
        if ((rotationStep % 2) == 1) (width, depth) = (depth, width);
        width += padding * 2f;
        depth += padding * 2f;
        return new Rect(x - width * 0.5f, z - depth * 0.5f, width, depth);
    }

    public const float DefaultGridSize = 1f;

    public static Vector2 SnapToGrid(Vector2 footprint, float x, float z, int rotationStep, float gridSize)
    {
        float width = footprint.x;
        float depth = footprint.y;
        if ((rotationStep % 2) == 1) (width, depth) = (depth, width);
        return new Vector2(SnapAxis(x, width, gridSize), SnapAxis(z, depth, gridSize));
    }

    private static float SnapAxis(float value, float size, float gridSize)
    {
        if (gridSize <= 0f) return value;
        int cells = Mathf.RoundToInt(size / gridSize);
        float half = (cells % 2) == 1 ? gridSize * 0.5f : 0f;
        return Mathf.Round((value - half) / gridSize) * gridSize + half;
    }

    public static bool Overlaps(Rect a, Rect b)
    {
        return a.xMin < b.xMax && a.xMax > b.xMin && a.yMin < b.yMax && a.yMax > b.yMin;
    }

    public static PlacementFailure Validate(
        FootprintLookup footprints,
        CityData city,
        string buildingId,
        float x, float z, int rotationStep,
        Rect cityBounds,
        PlacedBuildingData ignore = null)
    {
        if (!footprints(buildingId, out Vector2 footprint, out float padding)) return PlacementFailure.UnknownBuilding;
        if (!float.IsFinite(x) || !float.IsFinite(z)) return PlacementFailure.OutOfBounds;
        if (rotationStep < 0 || rotationStep > 3) return PlacementFailure.UnknownBuilding;

        Rect candidate = GetFootprintRect(footprint, padding, x, z, rotationStep);
        if (candidate.xMin < cityBounds.xMin || candidate.xMax > cityBounds.xMax ||
            candidate.yMin < cityBounds.yMin || candidate.yMax > cityBounds.yMax)
            return PlacementFailure.OutOfBounds;

        foreach (PlacedBuildingData other in city.Buildings)
        {
            if (other == ignore) continue;
            if (!footprints(other.BuildingId, out Vector2 otherFootprint, out float otherPadding)) continue;
            Rect otherRect = GetFootprintRect(otherFootprint, otherPadding, other.X, other.Z, other.RotationStep);
            if (Overlaps(candidate, otherRect)) return PlacementFailure.OverlapsExisting;
        }
        return PlacementFailure.None;
    }

    public static bool IsValidPlacement(
        FootprintLookup footprints, CityData city, string buildingId,
        float x, float z, int rotationStep, Rect cityBounds, PlacedBuildingData ignore = null)
    {
        return Validate(footprints, city, buildingId, x, z, rotationStep, cityBounds, ignore) == PlacementFailure.None;
    }
}
